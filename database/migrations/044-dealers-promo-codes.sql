-- Dealers and promo codes (migration 044).
-- A dealer (approved by the admin) shares products with their code; an order bought with it gives
-- the dealer part of Mesob's service charge, part of the price of Mesob's own products (both
-- percents set by the admin), and part of each owner's products (the percent that owner chose,
-- taken from what the owner earns). Promo codes from Mesob, a shop owner or a service owner take a
-- percent off: Mesob's off the whole bag (Mesob pays), an owner's off only their items (they pay).
CREATE TABLE IF NOT EXISTS dealer_profiles (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{4,12}$'),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'refused', 'stopped')),
  how_share text NOT NULL CHECK (char_length(how_share) BETWEEN 10 AND 500),
  note text,
  applied_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES app_users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS dealer_profiles_status_idx ON dealer_profiles(status, applied_at);
CREATE TABLE IF NOT EXISTS dealer_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  service_percent numeric(5, 2) NOT NULL DEFAULT 10 CHECK (service_percent BETWEEN 0 AND 100),
  product_percent numeric(5, 2) NOT NULL DEFAULT 3 CHECK (product_percent BETWEEN 0 AND 50),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO dealer_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS dealer_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (dealer_percent BETWEEN 0 AND 50);
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS dealer_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (dealer_percent BETWEEN 0 AND 50);
CREATE TABLE IF NOT EXISTS promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{4,16}$'),
  owner_kind text NOT NULL CHECK (owner_kind IN ('mesob', 'shop', 'service')),
  owner_id uuid REFERENCES app_users(id) ON DELETE CASCADE,
  percent integer NOT NULL CHECK (percent BETWEEN 1 AND 90),
  max_uses integer CHECK (max_uses > 0),
  ends_on date,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promo_codes_owner CHECK ((owner_kind = 'mesob') = (owner_id IS NULL))
);
CREATE INDEX IF NOT EXISTS promo_codes_owner_idx ON promo_codes(owner_kind, owner_id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_code_id uuid REFERENCES promo_codes(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_code text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_percent integer;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_discount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (promo_discount >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_owner_kind text CHECK (promo_owner_kind IN ('mesob', 'shop', 'service'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_owner_id uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS dealer_id uuid REFERENCES app_users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS orders_dealer_idx ON orders(dealer_id) WHERE dealer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_promo_idx ON orders(promo_code_id) WHERE promo_code_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_promo_owner_idx ON orders(promo_owner_id) WHERE promo_owner_id IS NOT NULL;
-- What a dealer earns from one order, and who gives it (owner_id; NULL: Mesob).
CREATE TABLE IF NOT EXISTS dealer_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dealer_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('service_charge', 'mesob', 'shop', 'service')),
  owner_id uuid REFERENCES app_users(id) ON DELETE RESTRICT,
  base numeric(12, 2) NOT NULL CHECK (base >= 0),
  percent numeric(5, 2) NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dealer_earnings_dealer_idx ON dealer_earnings(dealer_id, created_at);
CREATE INDEX IF NOT EXISTS dealer_earnings_owner_idx ON dealer_earnings(owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dealer_earnings_order_idx ON dealer_earnings(order_id);
-- Dealers withdraw what they earned like owners do.
ALTER TABLE shop_withdrawals DROP CONSTRAINT IF EXISTS shop_withdrawals_kind_check;
ALTER TABLE shop_withdrawals ADD CONSTRAINT shop_withdrawals_kind_check CHECK (kind IN ('shop', 'service', 'dealer'));
ALTER TABLE withdrawal_codes DROP CONSTRAINT IF EXISTS withdrawal_codes_kind_check;
ALTER TABLE withdrawal_codes ADD CONSTRAINT withdrawal_codes_kind_check CHECK (kind IN ('shop', 'service', 'dealer'));
-- Dealers' news.
ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed',
                        'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided',
                        'documents_submitted', 'documents_reviewed', 'shop_rated', 'owner_reported', 'report_decided', 'owner_warned',
                        'shop_documents_submitted', 'service_documents_submitted', 'shop_withdrawal_requested',
                        'service_withdrawal_requested', 'shop_policy_agreed', 'service_policy_agreed', 'shop_id_flagged',
                        'service_id_flagged', 'shop_rating_low', 'service_rating_low', 'shop_sold_out', 'product_sold_out',
                        'account_status', 'owner_updated', 'product_hidden', 'service_hidden', 'password_reset',
                        'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access', 'shop_page_cleared', 'service_page_cleared',
                        'package_submitted', 'package_reviewed', 'owner_sale_saved',
                        'support_message', 'support_reply', 'dealer_applied', 'dealer_decided', 'dealer_sale', 'dealer_withdrawal_requested'));
