#!/usr/bin/env python3
"""
本地市场数据更新脚本

用法：
    python local-update.py

说明：
    - 从本地运行，绕过 Vercel 地区限制
    - 从 Opinion API 获取最新市场数据
    - 直接更新 Vercel Postgres 数据库
    - 建议每天运行一次
"""

import os
import requests
import psycopg2
from psycopg2.extras import execute_values
from datetime import datetime, timedelta
from dotenv import load_dotenv

# 加载环境变量
load_dotenv()

# 配置
OPINION_API_KEY = os.getenv('OPINION_API_KEY')
POSTGRES_URL = os.getenv('POSTGRES_URL')
OPINION_API_BASE = 'https://openapi.opinion.trade/openapi'
MAX_RETRIES = 3
RETRY_DELAY = 2


def fetch_markets():
    """从 Opinion API 获取市场数据"""
    print("📡 正在获取市场数据...")

    url = f'{OPINION_API_BASE}/market'
    headers = {'apikey': OPINION_API_KEY, 'Accept': '*/*'}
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
            print(f"✅ 成功获取 {len(raw_markets)} 个市场")

            # 格式化数据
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

            return markets

        except Exception as e:
            if attempt < MAX_RETRIES - 1:
                print(f"⚠️  尝试 {attempt + 1} 失败，重试中...")
                import time
                time.sleep(RETRY_DELAY)
                continue
            raise Exception(f"Failed after {MAX_RETRIES} attempts: {str(e)}")


def update_database(markets):
    """更新数据库"""
    print("\n💾 正在更新数据库...")

    conn = psycopg2.connect(POSTGRES_URL)
    cur = conn.cursor()
    now = datetime.now(datetime.UTC) if hasattr(datetime, 'UTC') else datetime.utcnow()

    try:
        # 准备数据，使用字典去重
        market_dict = {}

        for market in markets:
            # 主市场
            market_id = market['market_id']
            if market_id:  # 确保 market_id 存在
                market_dict[market_id] = (
                    market_id,
                    market['market_title'],
                    market['status'],
                    market['yes_token_id'],
                    market['no_token_id'],
                    None,  # parent_market_id
                    False,  # is_child
                    now  # last_seen_at
                )

            # 子市场
            for child in market['child_markets']:
                child_id = child['market_id']
                if child_id:  # 确保 market_id 存在
                    market_dict[child_id] = (
                        child_id,
                        child['market_title'],
                        child['status'],
                        child['yes_token_id'],
                        child['no_token_id'],
                        market_id,  # parent_market_id
                        True,  # is_child
                        now  # last_seen_at
                    )

        # 转换为列表
        all_market_data = list(market_dict.values())

        if not all_market_data:
            print("⚠️  没有有效的市场数据")
            return

        # UPSERT 操作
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

        # 统计新增和更新
        cur.execute('SELECT COUNT(*) FROM markets WHERE created_at >= %s',
                   (now - timedelta(seconds=10),))
        new_count = cur.fetchone()[0]

        cur.execute('''
            SELECT COUNT(*) FROM markets
            WHERE updated_at >= %s AND created_at < %s
        ''', (now - timedelta(seconds=10), now - timedelta(seconds=10)))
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

        print(f"✅ 数据库更新成功！")
        print(f"   总计: {len(all_market_data)} 个市场")
        print(f"   新增: {new_count}")
        print(f"   更新: {updated_count}")
        print(f"   删除: {deleted_count}")

    except Exception as e:
        conn.rollback()
        raise Exception(f"数据库更新失败: {str(e)}")

    finally:
        cur.close()
        conn.close()


def main():
    """主函数"""
    print("=" * 50)
    print("🚀 Opinion 市场数据更新工具")
    print("=" * 50)

    # 检查环境变量
    if not OPINION_API_KEY:
        print("❌ 错误: OPINION_API_KEY 未设置")
        print("请在 .env 文件中配置 OPINION_API_KEY")
        return

    if not POSTGRES_URL:
        print("❌ 错误: POSTGRES_URL 未设置")
        print("请在 .env 文件中配置 POSTGRES_URL")
        print("可以从 Vercel Dashboard → Storage → Postgres 中获取")
        return

    try:
        # 1. 获取市场数据
        markets = fetch_markets()

        # 2. 更新数据库
        update_database(markets)

        print("\n" + "=" * 50)
        print("✨ 更新完成！")
        print("=" * 50)

    except Exception as e:
        print(f"\n❌ 错误: {str(e)}")
        import traceback
        traceback.print_exc()


if __name__ == '__main__':
    main()
