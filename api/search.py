"""
Vercel Serverless Function: 搜索市场
从 Postgres 数据库查询，并智能触发数据更新
"""
import os
import json
import psycopg2
import time
import requests
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from datetime import datetime, timedelta

DATABASE_URL = os.environ.get('POSTGRES_URL')
OPINION_API_KEY = os.environ.get('OPINION_API_KEY')
OPINION_API_BASE = 'https://openapi.opinion.trade/openapi'


def check_and_trigger_update(conn):
    """
    检查是否需要更新数据，如果距离上次更新超过1小时则触发更新
    返回：(是否触发了更新, 提示信息)
    """
    try:
        cur = conn.cursor()

        # 检查最后一次成功更新的时间
        cur.execute('''
            SELECT created_at
            FROM update_logs
            WHERE status = 'success'
            ORDER BY created_at DESC
            LIMIT 1
        ''')

        last_update = cur.fetchone()
        cur.close()

        # 如果从未更新过，或者距离上次更新超过1小时
        should_update = False
        if last_update is None:
            should_update = True
            message = "首次更新"
        else:
            last_update_time = last_update[0]
            time_diff = datetime.utcnow() - last_update_time
            if time_diff > timedelta(hours=1):
                should_update = True
                message = f"距离上次更新已过 {int(time_diff.total_seconds() / 60)} 分钟"

        if should_update:
            # 异步触发更新（不等待结果）
            from threading import Thread
            Thread(target=update_markets_data, daemon=True).start()
            return True, message

        return False, "数据为最新"

    except Exception as e:
        # 更新检查失败不影响搜索功能
        return False, f"检查更新失败: {str(e)}"


def update_markets_data():
    """
    后台更新市场数据（从 update-markets.py 复制的核心逻辑）
    """
    try:
        # 获取市场数据
        url = f'{OPINION_API_BASE}/market'
        headers = {'apikey': OPINION_API_KEY, 'Accept': '*/*'}
        params = {'status': 'activated', 'limit': '100', 'marketType': '2', 'page': '1'}

        response = requests.get(url, headers=headers, params=params, timeout=10)
        response.raise_for_status()
        data = response.json()

        if data.get('errno') != 0:
            raise Exception(f"API Error: {data.get('errmsg', 'Unknown error')}")

        raw_markets = data.get('result', {}).get('list', [])

        # 格式化市场数据
        markets = []
        for m in raw_markets:
            market = {
                'market_id': m.get('marketId') or m.get('id'),
                'market_title': m.get('marketTitle') or m.get('title'),
                'status': m.get('status', 'activated'),
                'yes_token_id': m.get('tokenIdYes') or m.get('yesTokenId'),
                'no_token_id': m.get('tokenIdNo') or m.get('noTokenId'),
                'child_markets': []
            }

            for c in m.get('childMarkets', []) or m.get('children', []):
                market['child_markets'].append({
                    'market_id': c.get('marketId') or c.get('id'),
                    'market_title': c.get('marketTitle') or c.get('title'),
                    'status': c.get('status', 'activated'),
                    'yes_token_id': c.get('tokenIdYes') or c.get('yesTokenId'),
                    'no_token_id': c.get('tokenIdNo') or c.get('noTokenId')
                })

            markets.append(market)

        # 更新数据库
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        now = datetime.utcnow()

        # 准备数据
        all_market_data = []
        for market in markets:
            # 主市场
            all_market_data.append((
                market['market_id'], market['market_title'], market['status'],
                market['yes_token_id'], market['no_token_id'],
                None, False, now
            ))

            # 子市场
            for child in market['child_markets']:
                all_market_data.append((
                    child['market_id'], child['market_title'], child['status'],
                    child['yes_token_id'], child['no_token_id'],
                    market['market_id'], True, now
                ))

        # UPSERT 操作
        from psycopg2.extras import execute_values
        upsert_query = '''
            INSERT INTO markets
            (market_id, market_title, status, yes_token_id, no_token_id,
             parent_market_id, is_child, last_seen_at)
            VALUES %s
            ON CONFLICT (market_id)
            DO UPDATE SET
                market_title = EXCLUDED.market_title,
                status = EXCLUDED.status,
                yes_token_id = EXCLUDED.yes_token_id,
                no_token_id = EXCLUDED.no_token_id,
                parent_market_id = EXCLUDED.parent_market_id,
                is_child = EXCLUDED.is_child,
                last_seen_at = EXCLUDED.last_seen_at,
                updated_at = CURRENT_TIMESTAMP
        '''

        execute_values(cur, upsert_query, all_market_data)

        # 删除 24 小时未见的市场
        delete_threshold = now - timedelta(hours=24)
        cur.execute('DELETE FROM markets WHERE last_seen_at < %s', (delete_threshold,))
        deleted_count = cur.rowcount

        # 记录日志
        cur.execute('''
            INSERT INTO update_logs
            (status, total_markets, new_markets, updated_markets, deleted_markets)
            VALUES (%s, %s, %s, %s, %s)
        ''', ('success', len(all_market_data), 0, 0, deleted_count))

        conn.commit()
        cur.close()
        conn.close()

    except Exception as e:
        # 静默失败，不影响搜索
        pass


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        # CORS 头
        self.send_response(200)
        self.send_header('Content-type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

        # 解析查询参数
        parsed_url = urlparse(self.path)
        query_params = parse_qs(parsed_url.query)
        search_query = query_params.get('q', [''])[0].strip()

        if not search_query:
            response = {
                'success': False,
                'error': '搜索关键词不能为空'
            }
            self.wfile.write(json.dumps(response).encode())
            return

        try:
            # 连接数据库
            conn = psycopg2.connect(DATABASE_URL)
            cur = conn.cursor()

            # 智能触发更新（不阻塞搜索）
            updated, update_msg = check_and_trigger_update(conn)

            # 搜索主市场（不区分大小写）
            cur.execute('''
                SELECT market_id, market_title, status, yes_token_id, no_token_id
                FROM markets
                WHERE is_child = FALSE
                  AND market_title ILIKE %s
                ORDER BY market_title
                LIMIT 50
            ''', (f'%{search_query}%',))

            parent_markets = cur.fetchall()
            results = []

            for pm in parent_markets:
                market = {
                    'market_id': pm[0],
                    'market_title': pm[1],
                    'status': pm[2],
                    'yes_token_id': pm[3],
                    'no_token_id': pm[4],
                    'child_markets': []
                }

                # 获取子市场
                cur.execute('''
                    SELECT market_id, market_title, status, yes_token_id, no_token_id
                    FROM markets
                    WHERE parent_market_id = %s
                    ORDER BY market_title
                ''', (pm[0],))

                children = cur.fetchall()
                for child in children:
                    market['child_markets'].append({
                        'market_id': child[0],
                        'market_title': child[1],
                        'status': child[2],
                        'yes_token_id': child[3],
                        'no_token_id': child[4]
                    })

                results.append(market)

            cur.close()
            conn.close()

            response = {
                'success': True,
                'query': search_query,
                'count': len(results),
                'results': results,
                'auto_updated': updated,
                'update_message': update_msg
            }
            self.wfile.write(json.dumps(response).encode())

        except Exception as e:
            response = {
                'success': False,
                'error': f'数据库查询失败: {str(e)}'
            }
            self.wfile.write(json.dumps(response).encode())

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()
