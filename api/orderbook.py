"""
Vercel Serverless Function: 获取订单簿
"""
import os
import json
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
import requests

OPINION_API_KEY = os.environ.get('OPINION_API_KEY', '')
OPINION_API_BASE = "https://openapi.opinion.trade/openapi"


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        # 解析查询参数
        parsed_url = urlparse(self.path)
        query_params = parse_qs(parsed_url.query)
        token_id = query_params.get('token_id', [''])[0].strip()

        # 设置 CORS 头
        self.send_response(200)
        self.send_header('Content-type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

        if not token_id:
            response = {
                "success": False,
                "error": "token_id 参数不能为空"
            }
            self.wfile.write(json.dumps(response).encode())
            return

        if not OPINION_API_KEY:
            response = {
                "success": False,
                "error": "OPINION_API_KEY 未配置"
            }
            self.wfile.write(json.dumps(response).encode())
            return

        try:
            # 调用 Opinion API 获取订单簿
            url = f"{OPINION_API_BASE}/token/orderbook"
            headers = {
                "apikey": OPINION_API_KEY,
                "Accept": "*/*"
            }
            params = {
                "token_id": token_id
            }

            api_response = requests.get(url, headers=headers, params=params, timeout=10)
            api_response.raise_for_status()
            data = api_response.json()

            # 检查 API 响应
            if data.get('errno') != 0:
                response = {
                    "success": False,
                    "error": f"Opinion API 错误: {data.get('errmsg', 'Unknown error')}"
                }
                self.wfile.write(json.dumps(response).encode())
                return

            result = data.get('result', {})

            # 提取订单簿数据
            bids = result.get('bids', [])
            asks = result.get('asks', [])

            # 只返回前5档（卖一到卖五）
            asks_top5 = asks[:5] if len(asks) >= 5 else asks

            response = {
                "success": True,
                "token_id": token_id,
                "timestamp": result.get('timestamp'),
                "orderbook": {
                    "bids": bids,
                    "asks": asks_top5
                }
            }
            self.wfile.write(json.dumps(response).encode())

        except requests.exceptions.RequestException as e:
            response = {
                "success": False,
                "error": f"API 繁忙，请稍后重试: {str(e)}"
            }
            self.wfile.write(json.dumps(response).encode())
        except Exception as e:
            response = {
                "success": False,
                "error": f"服务器错误: {str(e)}"
            }
            self.wfile.write(json.dumps(response).encode())

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()
