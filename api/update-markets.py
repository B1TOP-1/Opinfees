"""
Vercel Serverless Function: 更新市场数据
由 Vercel Cron 每小时触发一次

功能：
1. 调用 Opinion API 获取全部激活市场
2. 增量更新数据库（新增/更新）
3. 删除 24 小时未见的市场
4. 记录更新日志
"""
import os
import json
import time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
import psycopg2
from psycopg2.extras import execute_values
import requests

# 环境变量
DATABASE_URL = os.environ.get('POSTGRES_URL')
OPINION_API_KEY = os.environ.get('OPINION_API_KEY')
CRON_SECRET = os.environ.get('CRON_SECRET', 'default-secret')

# API 配置
OPINION_API_BASE = 'https://openapi.opinion.trade/openapi'
MAX_RETRIES = 3
RETRY_DELAY = 2  # 秒


def fetch_markets_from_opinion():
    """
    从 Opinion API 获取市场数据（带重试）
    """
    url = f'{OPINION_API_BASE}/market'
    headers = {
        'apikey': OPINION_API_KEY,
        'Accept': '*/*'
    }
    params = {
        'status': 'activated',
        'limit': '100',
        'marketType': '2',
        'page': '1'
    }

    for attempt in range(MAX_RETRIES):
        try:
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

                # 处理子市场
                for c in m.get('childMarkets', []) or m.get('children', []):
                    market['child_markets'].append({
                        'market_id': c.get('marketId') or c.get('id'),
                        'market_title': c.get('marketTitle') or c.get('title'),
                        'status': c.get('status', 'activated'),
                        'yes_token_id': c.get('tokenIdYes') or c.get('yesTokenId'),
                        'no_token_id': c.get('tokenIdNo') or c.get('noTokenId')
                    })

                markets.append(market)

            return markets

        except Exception as e:
            if attempt < MAX_RETRIES - 1:
                time.sleep(RETRY_DELAY)
                continue
            raise Exception(f"Failed after {MAX_RETRIES} attempts: {str(e)}")


def update_database(markets):
    """
    增量更新数据库

    策略：
    1. 新市场 → INSERT
    2. 已存在市场 → UPDATE last_seen_at
    3. 24小时未见的市场 → DELETE
    """
    conn = None
    try:
        # 连接数据库（带重试）
        for attempt in range(MAX_RETRIES):
            try:
                conn = psycopg2.connect(DATABASE_URL)
                break
            except Exception as e:
                if attempt < MAX_RETRIES - 1:
                    time.sleep(RETRY_DELAY)
                    continue
                raise

        cur = conn.cursor()
        now = datetime.utcnow()

        # 准备数据
        all_market_data = []
        current_market_ids = set()

        for market in markets:
            # 主市场
            all_market_data.append((
                market['market_id'],
                market['market_title'],
                market['status'],
                market['yes_token_id'],
                market['no_token_id'],
                None,  # parent_market_id
                False,  # is_child
                now  # last_seen_at
            ))
            current_market_ids.add(market['market_id'])

            # 子市场
            for child in market['child_markets']:
                all_market_data.append((
                    child['market_id'],
                    child['market_title'],
                    child['status'],
                    child['yes_token_id'],
                    child['no_token_id'],
                    market['market_id'],  # parent_market_id
                    True,  # is_child
                    now  # last_seen_at
                ))
                current_market_ids.add(child['market_id'])

        # UPSERT 操作（PostgreSQL 9.5+）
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

        # 统计新增和更新的数量
        cur.execute('SELECT COUNT(*) FROM markets WHERE created_at >= %s', (now - timedelta(seconds=10),))
        new_count = cur.fetchone()[0]

        cur.execute('SELECT COUNT(*) FROM markets WHERE updated_at >= %s AND created_at < %s',
                   (now - timedelta(seconds=10), now - timedelta(seconds=10)))
        updated_count = cur.fetchone()[0]

        # 删除 24 小时未见的市场
        delete_threshold = now - timedelta(hours=24)
        cur.execute('''
            DELETE FROM markets
            WHERE last_seen_at < %s
            RETURNING market_id
        ''', (delete_threshold,))
        deleted_markets = cur.fetchall()
        deleted_count = len(deleted_markets)

        # 记录日志
        cur.execute('''
            INSERT INTO update_logs
            (status, total_markets, new_markets, updated_markets, deleted_markets)
            VALUES (%s, %s, %s, %s, %s)
        ''', ('success', len(all_market_data), new_count, updated_count, deleted_count))

        conn.commit()
        cur.close()

        return {
            'total': len(all_market_data),
            'new': new_count,
            'updated': updated_count,
            'deleted': deleted_count
        }

    except Exception as e:
        if conn:
            conn.rollback()
            cur = conn.cursor()
            cur.execute('''
                INSERT INTO update_logs
                (status, error_message)
                VALUES (%s, %s)
            ''', ('error', str(e)))
            conn.commit()
            cur.close()
        raise

    finally:
        if conn:
            conn.close()


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        # 验证 Cron Secret（安全性）
        auth_header = self.headers.get('Authorization', '')

        if auth_header != f'Bearer {CRON_SECRET}':
            self.send_response(401)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            response = {'success': False, 'error': 'Unauthorized'}
            self.wfile.write(json.dumps(response).encode())
            return

        try:
            # 1. 获取市场数据
            markets = fetch_markets_from_opinion()

            # 2. 更新数据库
            stats = update_database(markets)

            # 3. 返回成功
            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()

            response = {
                'success': True,
                'timestamp': datetime.utcnow().isoformat(),
                'stats': stats,
                'message': f'Updated {stats["total"]} markets: {stats["new"]} new, {stats["updated"]} updated, {stats["deleted"]} deleted'
            }
            self.wfile.write(json.dumps(response).encode())

        except Exception as e:
            self.send_response(500)
            self.send_header('Content-type', 'application/json')
            self.end_headers()

            response = {
                'success': False,
                'error': str(e),
                'timestamp': datetime.utcnow().isoformat()
            }
            self.wfile.write(json.dumps(response).encode())

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        self.end_headers()
