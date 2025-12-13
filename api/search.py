"""
Vercel Serverless Function: 搜索市场
从 Postgres 数据库查询
"""
import os
import json
import psycopg2
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

DATABASE_URL = os.environ.get('POSTGRES_URL')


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
                'results': results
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
