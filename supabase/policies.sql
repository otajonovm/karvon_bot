-- Karvon: RLS (A2)
-- Bot SUPABASE_SERVICE_KEY (service_role) bilan ishlaydi — RLS bypass.
-- anon / authenticated uchun ochiq FOR ALL policy YO'Q.

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE brokers ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_tracking ENABLE ROW LEVEL SECURITY;

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bot_brokers_all" ON brokers;
DROP POLICY IF EXISTS "bot_users_all" ON users;
DROP POLICY IF EXISTS "bot_drivers_all" ON drivers;
DROP POLICY IF EXISTS "bot_orders_all" ON orders;
DROP POLICY IF EXISTS "bot_order_tracking_all" ON order_tracking;
DROP POLICY IF EXISTS "bot_payments_all" ON payments;

DO $$
BEGIN
  ALTER TABLE phone_reveals ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "bot_phone_reveals_all" ON phone_reveals;
EXCEPTION WHEN undefined_table THEN
  NULL;
END $$;

ALTER TABLE IF EXISTS bot_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS service_heartbeats ENABLE ROW LEVEL SECURITY;
