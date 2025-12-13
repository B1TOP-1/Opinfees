-- Vercel Postgres 数据库表结构
--
-- 使用方法：
-- 1. 在 Vercel 创建 Postgres 数据库
-- 2. 在数据库查询界面运行此 SQL

-- 创建市场数据表
CREATE TABLE IF NOT EXISTS markets (
    market_id VARCHAR(100) PRIMARY KEY,
    market_title TEXT NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'activated',
    yes_token_id TEXT,
    no_token_id TEXT,
    parent_market_id VARCHAR(100),
    is_child BOOLEAN DEFAULT FALSE,
    last_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 创建索引以提高查询性能
CREATE INDEX IF NOT EXISTS idx_market_title_search
    ON markets USING gin(to_tsvector('english', market_title));

CREATE INDEX IF NOT EXISTS idx_parent_market_id
    ON markets(parent_market_id)
    WHERE parent_market_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_status
    ON markets(status);

CREATE INDEX IF NOT EXISTS idx_last_seen_at
    ON markets(last_seen_at);

CREATE INDEX IF NOT EXISTS idx_is_child
    ON markets(is_child);

-- 创建更新时间自动更新触发器
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_markets_updated_at
    BEFORE UPDATE ON markets
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- 创建日志表（可选，用于调试）
CREATE TABLE IF NOT EXISTS update_logs (
    id SERIAL PRIMARY KEY,
    status VARCHAR(20) NOT NULL,
    total_markets INTEGER,
    new_markets INTEGER,
    updated_markets INTEGER,
    deleted_markets INTEGER,
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE markets IS '存储 Opinion 市场数据';
COMMENT ON COLUMN markets.market_id IS '市场唯一ID';
COMMENT ON COLUMN markets.market_title IS '市场标题';
COMMENT ON COLUMN markets.status IS '市场状态: activated, closed, resolved';
COMMENT ON COLUMN markets.yes_token_id IS 'Yes token ID，用于查询订单簿';
COMMENT ON COLUMN markets.no_token_id IS 'No token ID，用于查询订单簿';
COMMENT ON COLUMN markets.parent_market_id IS '父市场ID（仅子市场有值）';
COMMENT ON COLUMN markets.is_child IS '是否为子市场';
COMMENT ON COLUMN markets.last_seen_at IS '最后一次在API中看到的时间';
COMMENT ON COLUMN markets.created_at IS '首次创建时间';
COMMENT ON COLUMN markets.updated_at IS '最后更新时间';

-- 创建视图：主市场和子市场按组显示
CREATE OR REPLACE VIEW markets_grouped AS
SELECT
    m.market_id as market_id,
    CASE
        WHEN m.is_child = FALSE THEN '🔵 ' || m.market_title
        ELSE '  └─ ' || m.market_title
    END as market_title,
    m.status,
    m.yes_token_id,
    m.no_token_id,
    CASE
        WHEN m.is_child = FALSE THEN NULL
        ELSE m.parent_market_id
    END as parent_market_id,
    m.is_child,
    m.last_seen_at,
    m.created_at,
    m.updated_at
FROM (
    -- 主市场
    SELECT
        market_id,
        market_title,
        status,
        yes_token_id,
        no_token_id,
        parent_market_id,
        is_child,
        last_seen_at,
        created_at,
        updated_at,
        market_id as group_id,
        0 as display_order
    FROM markets
    WHERE is_child = FALSE

    UNION ALL

    -- 子市场
    SELECT
        market_id,
        market_title,
        status,
        yes_token_id,
        no_token_id,
        parent_market_id,
        is_child,
        last_seen_at,
        created_at,
        updated_at,
        parent_market_id as group_id,
        market_id as display_order
    FROM markets
    WHERE is_child = TRUE
) m
ORDER BY m.group_id, m.display_order;

COMMENT ON VIEW markets_grouped IS '主市场和子市场分组显示视图';
