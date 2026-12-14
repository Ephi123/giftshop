-- 030: shop owners. The admin makes their account for one kind of product; their products wait
-- for approval; Mesbo adds its percents to their price; sales are kept, and owners withdraw.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

ALTER TYPE account_role ADD VALUE IF NOT EXISTS 'shop_owner';

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed',
                        'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided'));

-- Shop owners sell their own products of one kind (a shop category). The admin makes the
-- account; each new or changed product waits for approval. Customers pay the owner's price
-- plus Mesbo's percents; each sale keeps what the owner earns, and owners withdraw it.
CREATE TABLE IF NOT EXISTS shop_owner_profiles (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  business_name text NOT NULL,
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS shop_fee_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  service_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (service_percent BETWEEN 0 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO shop_fee_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
-- A shop owner's product: price is what customers pay (their price plus Mesbo's service percent).
-- is_active is kept as: shown by the owner, approved, not hidden by the admin, not removed.
ALTER TABLE products ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES app_users(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS owner_price numeric(12, 2) CHECK (owner_price > 0);
-- Shipping is charged per kilometre at checkout, so Mesbo adds only its service percent.
ALTER TABLE shop_fee_settings DROP COLUMN IF EXISTS shipping_percent;
-- Mesbo's charge by price band: a fixed amount below low_limit, service_percent up to
-- high_limit, a fixed amount above. It starts as 300 birr below 5,000, 10% to 7,000, 700 above.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'shop_fee_settings' AND column_name = 'low_limit') THEN
    ALTER TABLE shop_fee_settings
      ADD COLUMN low_limit numeric(12, 2) NOT NULL DEFAULT 5000 CHECK (low_limit > 0),
      ADD COLUMN low_fee numeric(12, 2) NOT NULL DEFAULT 300 CHECK (low_fee >= 0),
      ADD COLUMN high_limit numeric(12, 2) NOT NULL DEFAULT 7000,
      ADD COLUMN high_fee numeric(12, 2) NOT NULL DEFAULT 700 CHECK (high_fee >= 0),
      ADD CONSTRAINT shop_fee_settings_limits CHECK (high_limit >= low_limit);
    UPDATE shop_fee_settings SET service_percent = 10;
  END IF;
END $$;
UPDATE products SET price = products.owner_price + CASE WHEN products.owner_price < fees.low_limit THEN fees.low_fee
    WHEN products.owner_price <= fees.high_limit THEN round(products.owner_price * fees.service_percent) / 100
    ELSE fees.high_fee END
  FROM shop_fee_settings fees WHERE products.owner_id IS NOT NULL;
ALTER TABLE products ADD COLUMN IF NOT EXISTS owner_active boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN IF NOT EXISTS approved_at timestamptz DEFAULT now();
ALTER TABLE products ALTER COLUMN approved_at DROP DEFAULT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS was_approved boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS hidden_by_admin boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS removed_at timestamptz;
CREATE INDEX IF NOT EXISTS products_owner_idx ON products(owner_id) WHERE owner_id IS NOT NULL;
-- Each shop owner's product in an order (on its own or in a package), with what they earn.
CREATE TABLE IF NOT EXISTS shop_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  product_name text NOT NULL,
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  owner_price numeric(12, 2) NOT NULL,
  customer_price numeric(12, 2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shop_sales_owner_idx ON shop_sales(owner_id, created_at);
CREATE INDEX IF NOT EXISTS shop_sales_order_idx ON shop_sales(order_id);
-- Money an owner asked to take out. It leaves their balance at once; rejected gives it back.
CREATE TABLE IF NOT EXISTS shop_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  method text NOT NULL,
  account text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'paid', 'rejected')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES app_users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS shop_withdrawals_owner_idx ON shop_withdrawals(owner_id, created_at);
-- Service owners withdraw too (kind), and money marked sent carries the transaction number and
-- the bill (a photo or PDF) the admin attached.
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'shop' CHECK (kind IN ('shop', 'service'));
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS transaction_ref text;
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS receipt_type text CHECK (receipt_type IN ('image/jpeg', 'application/pdf'));
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS receipt_name text;
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS receipt_base64 text;
