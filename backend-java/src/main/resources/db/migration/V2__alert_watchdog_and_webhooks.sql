ALTER TABLE price_alerts
    ADD COLUMN IF NOT EXISTS cooldown_seconds INTEGER NOT NULL DEFAULT 300,
    ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_price NUMERIC(20, 8),
    ADD COLUMN IF NOT EXISTS triggered_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS alert_webhooks (
    id BIGSERIAL PRIMARY KEY,
    owner_username VARCHAR(64) NOT NULL,
    channel_type VARCHAR(24) NOT NULL,
    label VARCHAR(80) NOT NULL,
    webhook_url VARCHAR(500) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alert_deliveries (
    id BIGSERIAL PRIMARY KEY,
    alert_id BIGINT REFERENCES price_alerts(id) ON DELETE SET NULL,
    webhook_id BIGINT REFERENCES alert_webhooks(id) ON DELETE SET NULL,
    owner_username VARCHAR(64) NOT NULL,
    pair VARCHAR(24) NOT NULL,
    condition_type VARCHAR(24) NOT NULL,
    trigger_price NUMERIC(20, 8) NOT NULL,
    ai_summary TEXT NOT NULL,
    status VARCHAR(24) NOT NULL,
    http_status INTEGER,
    response_excerpt VARCHAR(400),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
