-- A2 / A7 / C1 / C8 / trial / B14: xavfsizlik + P2P to'lov tayyorligi
-- Bot faqat service_role bilan ishlaydi; anon uchun ochiq policy olib tashlanadi.

-- ─── Trial (yangi broker 3 kun) ─────────────────────────────────────────────
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS trial_expires_at TIMESTAMPTZ;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS reminder_3d_sent BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS reminder_1d_sent BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS reminder_expired_sent BOOLEAN NOT NULL DEFAULT FALSE;

-- ─── Phone reveals ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS phone_reveals (
  id           BIGSERIAL PRIMARY KEY,
  order_id     BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  driver_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_phone_reveals_order
  ON phone_reveals (order_id, created_at DESC);

-- ─── Payments: kengaytirilgan status va maydonlar ───────────────────────────
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS payment_code TEXT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS receipt_file_unique_id TEXT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS receipt_kind TEXT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS reject_reason TEXT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS reviewed_by BIGINT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS admin_message_chat_id BIGINT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS admin_message_id BIGINT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS admin_reminded_at TIMESTAMPTZ;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS user_delay_notified_at TIMESTAMPTZ;

-- receipt_photo_id ixtiyoriy (awaiting_receipt uchun)
DO $$
BEGIN
  ALTER TABLE payments ALTER COLUMN receipt_photo_id DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

-- Status check yangilash
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN ('awaiting_receipt', 'pending', 'approved', 'rejected', 'expired', 'cancelled'));

-- Noyob kod
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_payment_code
  ON payments (payment_code)
  WHERE payment_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_receipt_unique
  ON payments (receipt_file_unique_id)
  WHERE receipt_file_unique_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_awaiting
  ON payments (status, created_at DESC)
  WHERE status IN ('awaiting_receipt', 'pending');

-- ─── A2: RLS — anon/authenticated ochiq yozishni yopish ─────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'drivers', 'orders', 'brokers', 'order_tracking', 'payments', 'phone_reveals'
  ]
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXCEPTION WHEN undefined_table THEN
      NULL;
    END;
  END LOOP;
END $$;

DROP POLICY IF EXISTS "bot_brokers_all" ON brokers;
DROP POLICY IF EXISTS "bot_users_all" ON users;
DROP POLICY IF EXISTS "bot_drivers_all" ON drivers;
DROP POLICY IF EXISTS "bot_orders_all" ON orders;
DROP POLICY IF EXISTS "bot_order_tracking_all" ON order_tracking;
DROP POLICY IF EXISTS "bot_payments_all" ON payments;
DROP POLICY IF EXISTS "bot_phone_reveals_all" ON phone_reveals;

-- service_role RLS ni bypass qiladi; anon uchun policy yo'q = ruxsat yo'q.

-- ─── consume_order_slot: Toshkent kuni + trial ──────────────────────────────
CREATE OR REPLACE FUNCTION consume_order_slot(p_user_id BIGINT)
RETURNS TABLE(allowed BOOLEAN, reason TEXT)
LANGUAGE plpgsql AS $$
DECLARE
  u users%ROWTYPE;
  today DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::DATE;
BEGIN
  SELECT * INTO u FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'user_not_found'::TEXT;
    RETURN;
  END IF;

  IF u.last_order_date IS DISTINCT FROM today THEN
    u.daily_orders_count := 0;
    UPDATE users
    SET daily_orders_count = 0, last_order_date = today, updated_at = NOW()
    WHERE id = p_user_id;
  END IF;

  IF u.subscription_plan <> 'free'
     AND u.subscription_expires_at IS NOT NULL
     AND u.subscription_expires_at > NOW() THEN
    RETURN QUERY SELECT TRUE, 'paid'::TEXT;
    RETURN;
  END IF;

  IF u.trial_expires_at IS NOT NULL AND u.trial_expires_at > NOW() THEN
    RETURN QUERY SELECT TRUE, 'trial'::TEXT;
    RETURN;
  END IF;

  IF COALESCE(u.single_order_credits, 0) > 0 THEN
    UPDATE users
    SET single_order_credits = single_order_credits - 1, updated_at = NOW()
    WHERE id = p_user_id;
    RETURN QUERY SELECT TRUE, 'single_order'::TEXT;
    RETURN;
  END IF;

  IF COALESCE(u.daily_orders_count, 0) < 1 THEN
    UPDATE users
    SET daily_orders_count = COALESCE(daily_orders_count, 0) + 1,
        last_order_date = today,
        updated_at = NOW()
    WHERE id = p_user_id;
    RETURN QUERY SELECT TRUE, 'free'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT FALSE, 'daily_limit'::TEXT;
END;
$$;

-- ─── approve_payment: muddatni stack qilish + review metadata ───────────────
DROP FUNCTION IF EXISTS approve_payment(BIGINT);
DROP FUNCTION IF EXISTS approve_payment(BIGINT, BIGINT);

CREATE OR REPLACE FUNCTION approve_payment(p_payment_id BIGINT, p_admin_id BIGINT DEFAULT NULL)
RETURNS SETOF payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p payments%ROWTYPE;
  u users%ROWTYPE;
  base_ts TIMESTAMPTZ;
BEGIN
  SELECT * INTO p
  FROM payments
  WHERE id = p_payment_id AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE payments
  SET status = 'approved',
      reviewed_by = p_admin_id,
      reviewed_at = NOW()
  WHERE id = p_payment_id;

  IF p.plan = 'single_order' THEN
    UPDATE users
    SET single_order_credits = COALESCE(single_order_credits, 0) + 1,
        updated_at = NOW()
    WHERE id = p.user_id;
  ELSE
    SELECT * INTO u FROM users WHERE id = p.user_id FOR UPDATE;
    base_ts := NOW();
    IF u.subscription_expires_at IS NOT NULL AND u.subscription_expires_at > base_ts THEN
      base_ts := u.subscription_expires_at;
    END IF;

    IF p.plan = 'pro_weekly' THEN
      UPDATE users
      SET subscription_plan = p.plan,
          subscription_expires_at = base_ts + INTERVAL '7 days',
          reminder_3d_sent = FALSE,
          reminder_1d_sent = FALSE,
          reminder_expired_sent = FALSE,
          updated_at = NOW()
      WHERE id = p.user_id;
    ELSE
      UPDATE users
      SET subscription_plan = p.plan,
          subscription_expires_at = base_ts + INTERVAL '30 days',
          reminder_3d_sent = FALSE,
          reminder_1d_sent = FALSE,
          reminder_expired_sent = FALSE,
          updated_at = NOW()
      WHERE id = p.user_id;
    END IF;
  END IF;

  SELECT * INTO p FROM payments WHERE id = p_payment_id;
  RETURN NEXT p;
END;
$$;
