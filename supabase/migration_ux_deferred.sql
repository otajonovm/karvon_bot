-- Deferred UX: sessions, order price, return trips, broker intro, scraper heartbeat.
-- Service role bypasses RLS. anon uchun ochiq policy qo'shilmaydi.

CREATE TABLE IF NOT EXISTS bot_sessions (
  user_id    BIGINT NOT NULL,
  flow       TEXT NOT NULL,
  state      JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, flow)
);

ALTER TABLE bot_sessions ENABLE ROW LEVEL SECURITY;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS price_uzs BIGINT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS price_text TEXT;

ALTER TABLE drivers ADD COLUMN IF NOT EXISTS accepts_return BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE brokers ADD COLUMN IF NOT EXISTS intro_seen BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS service_heartbeats (
  service  TEXT PRIMARY KEY,
  seen_at  TIMESTAMPTZ NOT NULL,
  detail   TEXT
);

ALTER TABLE service_heartbeats ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_orders_broker_active
  ON orders (broker_user_id, created_at DESC)
  WHERE status = 'active' AND broker_user_id IS NOT NULL;
