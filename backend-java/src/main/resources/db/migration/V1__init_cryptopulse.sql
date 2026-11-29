CREATE TABLE IF NOT EXISTS portfolios (
    id BIGSERIAL PRIMARY KEY,
    owner_username VARCHAR(64) NOT NULL UNIQUE,
    display_name VARCHAR(120) NOT NULL,
    base_currency VARCHAR(16) NOT NULL DEFAULT 'USDT',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portfolio_positions (
    id BIGSERIAL PRIMARY KEY,
    portfolio_id BIGINT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
    symbol VARCHAR(24) NOT NULL,
    quantity NUMERIC(20, 8) NOT NULL,
    avg_entry_price NUMERIC(20, 8) NOT NULL,
    notes VARCHAR(255),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS price_alerts (
    id BIGSERIAL PRIMARY KEY,
    owner_username VARCHAR(64) NOT NULL,
    pair VARCHAR(24) NOT NULL,
    condition_type VARCHAR(24) NOT NULL,
    threshold_price NUMERIC(20, 8) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    triggered BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS backtest_runs (
    id BIGSERIAL PRIMARY KEY,
    owner_username VARCHAR(64) NOT NULL,
    pair VARCHAR(24) NOT NULL,
    timeframe VARCHAR(12) NOT NULL,
    strategy VARCHAR(48) NOT NULL,
    initial_cash NUMERIC(20, 4) NOT NULL,
    final_equity NUMERIC(20, 4) NOT NULL,
    total_return_pct NUMERIC(12, 4) NOT NULL,
    sharpe_ratio NUMERIC(12, 4) NOT NULL,
    max_drawdown_pct NUMERIC(12, 4) NOT NULL,
    win_rate_pct NUMERIC(12, 4) NOT NULL,
    trade_count INTEGER NOT NULL,
    data_source VARCHAR(16) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS market_candles (
    bucket_time TIMESTAMPTZ NOT NULL,
    pair VARCHAR(24) NOT NULL,
    timeframe VARCHAR(12) NOT NULL,
    exchange VARCHAR(32) NOT NULL,
    open_price NUMERIC(20, 8) NOT NULL,
    high_price NUMERIC(20, 8) NOT NULL,
    low_price NUMERIC(20, 8) NOT NULL,
    close_price NUMERIC(20, 8) NOT NULL,
    volume NUMERIC(24, 8) NOT NULL,
    PRIMARY KEY (bucket_time, pair, timeframe, exchange)
);

-- Enable TimescaleDB hypertable automatically when Timescale extension is present (no-op on standard PostgreSQL)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'timescaledb') THEN
        CREATE EXTENSION IF NOT EXISTS timescaledb;
        PERFORM create_hypertable('market_candles', 'bucket_time', if_not_exists => TRUE);
    END IF;
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'TimescaleDB hypertable skipped: %', SQLERRM;
END $$;

-- Pre-seeded portfolio demo data for zero-friction visitor experience
INSERT INTO portfolios (owner_username, display_name, base_currency)
VALUES ('demo-trader', 'CryptoPulse Demo Desk', 'USDT')
ON CONFLICT (owner_username) DO NOTHING;

INSERT INTO portfolio_positions (portfolio_id, symbol, quantity, avg_entry_price, notes)
SELECT p.id, v.symbol, v.quantity, v.avg_entry_price, v.notes
FROM portfolios p
CROSS JOIN (
    VALUES
        ('BTC/USDT', 0.42000000, 68500.00, 'Core BTC trend position'),
        ('ETH/USDT', 4.50000000, 2650.00, 'L1 momentum allocation'),
        ('SOL/USDT', 28.00000000, 145.00, 'High-beta tactical sleeve')
) AS v(symbol, quantity, avg_entry_price, notes)
WHERE p.owner_username = 'demo-trader'
  AND NOT EXISTS (SELECT 1 FROM portfolio_positions pp WHERE pp.portfolio_id = p.id);

INSERT INTO price_alerts (owner_username, pair, condition_type, threshold_price, active, triggered)
SELECT 'demo-trader', 'BTC/USDT', 'ABOVE', 98000.00, TRUE, FALSE
WHERE NOT EXISTS (SELECT 1 FROM price_alerts WHERE owner_username = 'demo-trader');
