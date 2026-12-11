-- Karvon MVP schema for Supabase (PostgreSQL)

-- Users registered via the bot
CREATE TABLE IF NOT EXISTS users (
  id          BIGINT PRIMARY KEY,          -- Telegram user ID
  phone       TEXT NOT NULL,
  role        TEXT CHECK (role IN ('role_client', 'role_driver')),
  subscription_plan TEXT NOT NULL DEFAULT 'free',
  subscription_expires_at TIMESTAMPTZ,
  daily_orders_count INTEGER NOT NULL DEFAULT 0,
  last_order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  single_order_credits INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Broker profiles (logistlar)
CREATE TABLE IF NOT EXISTS brokers (
  user_id     BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone       TEXT NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Driver profiles (only for users with role_driver)
CREATE TABLE IF NOT EXISTS drivers (
  user_id           BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  car_type          TEXT NOT NULL,
  truck_type        TEXT,
  preferred_route   TEXT NOT NULL,
  from_region       TEXT,
  to_region         TEXT,
  truck_number      TEXT,
  preferred_routes  JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_location  TEXT,
  full_name         TEXT,
  body_type         TEXT,
  rating            NUMERIC(3, 2) NOT NULL DEFAULT 5.0,
  completed_trips   INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'busy')),
  is_verified       BOOLEAN NOT NULL DEFAULT false,
  passport_file_id  TEXT,
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- Live driver geolocation per order (Phase 1)
-- NOTE: orders jadvali avval yaratilishi kerak (setup_fresh.sql tartibiga qarang)

-- Cargo orders (from bot wizard or scraper) — order_tracking dan OLDIN
CREATE TABLE IF NOT EXISTS orders (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_region       TEXT NOT NULL,
  to_region         TEXT NOT NULL,
  car_type          TEXT NOT NULL,
  cargo_details     TEXT NOT NULL,
  phone_number      TEXT NOT NULL,
  broker_phone      TEXT,
  broker_user_id    BIGINT REFERENCES users(id),
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'taken')),
  taken_by          BIGINT REFERENCES users(id),
  source            TEXT NOT NULL DEFAULT 'bot' CHECK (source IN ('bot', 'scraper')),
  source_group      TEXT,
  source_message_id BIGINT,
  raw_text          TEXT,
  sender_username     TEXT,
  sender_telegram_id  BIGINT,
  notification_refs JSONB DEFAULT '[]'::jsonb,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_tracking (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  latitude    DOUBLE PRECISION NOT NULL,
  longitude   DOUBLE PRECISION NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id                BIGSERIAL PRIMARY KEY,
  user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan              TEXT NOT NULL CHECK (plan IN ('pro_weekly', 'pro_monthly', 'single_order')),
  amount_uzs        BIGINT NOT NULL CHECK (amount_uzs > 0),
  receipt_photo_id  TEXT NOT NULL,
  payer_first_name  TEXT,
  payer_username    TEXT,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_drivers_match ON drivers (car_type, preferred_route);
CREATE INDEX IF NOT EXISTS idx_drivers_status ON drivers (status);
CREATE INDEX IF NOT EXISTS idx_drivers_current_location ON drivers (current_location);
CREATE INDEX IF NOT EXISTS idx_drivers_preferred_routes ON drivers USING GIN (preferred_routes);
CREATE INDEX IF NOT EXISTS idx_order_tracking_order ON order_tracking (order_id);
CREATE INDEX IF NOT EXISTS idx_order_tracking_latest ON order_tracking (order_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_route ON orders (from_region, to_region, car_type);

-- Deferred UX columns (also in migration_ux_deferred.sql)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS price_uzs BIGINT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS price_text TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS accepts_return BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE brokers ADD COLUMN IF NOT EXISTS intro_seen BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS bot_sessions (
  user_id    BIGINT NOT NULL,
  flow       TEXT NOT NULL,
  state      JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, flow)
);

CREATE TABLE IF NOT EXISTS service_heartbeats (
  service  TEXT PRIMARY KEY,
  seen_at  TIMESTAMPTZ NOT NULL,
  detail   TEXT
);
