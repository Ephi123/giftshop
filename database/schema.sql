-- Mesbo PostgreSQL starting schema.
-- Apply once to a new PostgreSQL 13+ database. Application secrets do not
-- belong in this schema. Current product and gift uploads are stored inline.

BEGIN;

CREATE TYPE auth_provider AS ENUM ('google', 'phone', 'email_password', 'telegram');
CREATE TYPE account_role AS ENUM ('customer', 'admin', 'delivery', 'service_owner', 'shop_owner');
CREATE TYPE order_status AS ENUM ('placed', 'processing', 'shipped', 'delivered');
CREATE TYPE cart_status AS ENUM ('active', 'converted', 'abandoned');
CREATE TYPE gift_media_type AS ENUM ('video', 'audio');

CREATE TABLE app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL,
  profile_image text,
  must_change_password boolean NOT NULL DEFAULT false,
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role account_role NOT NULL DEFAULT 'customer',
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE auth_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider auth_provider NOT NULL,
  provider_subject text NOT NULL,
  email text,
  phone_e164 text,
  phone_verified_at timestamptz,
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subject),
  CHECK (provider <> 'phone' OR phone_e164 IS NOT NULL)
);

CREATE INDEX auth_identities_user_id_idx ON auth_identities(user_id);

CREATE TABLE customer_profiles (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE RESTRICT,
  email text,
  phone_e164 text,
  phone_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX customer_profiles_phone_unique_idx
  ON customer_profiles(phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE UNIQUE INDEX customer_profiles_email_unique_idx
  ON customer_profiles(lower(email)) WHERE email IS NOT NULL;

CREATE TABLE email_login_attempts (
  email text PRIMARY KEY,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE delivery_profiles (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  phone_e164 text NOT NULL UNIQUE,
  phone_verified_at timestamptz,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE phone_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('signup', 'profile', 'delivery')),
  code_hash text NOT NULL,
  user_id uuid REFERENCES app_users(id) ON DELETE CASCADE,
  order_id uuid,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (purpose = 'delivery' AND order_id IS NOT NULL AND user_id IS NOT NULL) OR
    (purpose <> 'delivery' AND order_id IS NULL)
  )
);

CREATE INDEX phone_verifications_active_idx
  ON phone_verifications(phone_e164, purpose, created_at DESC)
  WHERE consumed_at IS NULL;

CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  name text NOT NULL,
  description text NOT NULL,
  price numeric(12, 2) NOT NULL CHECK (price > 0),
  -- Pieces, or kilograms when sale_unit is 'kg' (price is then per kg).
  stock_quantity numeric(12, 3) NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  sale_unit text NOT NULL DEFAULT 'piece',
  unit_step numeric(6, 3) NOT NULL DEFAULT 1,
  CONSTRAINT products_sale_unit_check CHECK (
    (sale_unit = 'piece' AND unit_step = 1) OR (sale_unit = 'kg' AND unit_step IN (0.25, 0.5, 1))),
  background_color char(7) NOT NULL DEFAULT '#e8e9df'
    CHECK (background_color ~ '^#[0-9A-Fa-f]{6}$'),
  tag text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX products_category_active_idx ON products(category_id, is_active);

CREATE TABLE product_color_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name text NOT NULL,
  swatch_hex char(7) NOT NULL CHECK (swatch_hex ~ '^#[0-9A-Fa-f]{6}$'),
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  UNIQUE (product_id, name),
  UNIQUE (id, product_id)
);

CREATE TABLE product_size_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name text NOT NULL,
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  UNIQUE (product_id, name)
);

CREATE TABLE product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  color_option_id uuid,
  image_url text,
  storage_key text,
  alt_text text NOT NULL DEFAULT '',
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(image_url, storage_key) = 1),
  FOREIGN KEY (color_option_id, product_id)
    REFERENCES product_color_options(id, product_id) ON DELETE CASCADE
);

CREATE INDEX product_images_gallery_idx
  ON product_images(product_id, color_option_id, position);
CREATE UNIQUE INDEX product_images_one_base_primary_idx
  ON product_images(product_id) WHERE color_option_id IS NULL AND is_primary;
CREATE UNIQUE INDEX product_images_one_color_primary_idx
  ON product_images(color_option_id) WHERE color_option_id IS NOT NULL AND is_primary;

CREATE TABLE carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  guest_token_hash text,
  status cart_status NOT NULL DEFAULT 'active',
  currency char(3) NOT NULL DEFAULT 'USD',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR guest_token_hash IS NOT NULL)
);

CREATE UNIQUE INDEX carts_one_active_per_user_idx
  ON carts(user_id) WHERE status = 'active' AND user_id IS NOT NULL;
CREATE UNIQUE INDEX carts_one_active_per_guest_idx
  ON carts(guest_token_hash) WHERE status = 'active' AND guest_token_hash IS NOT NULL;

CREATE TABLE cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  selection_key text NOT NULL DEFAULT '',
  selected_options jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(selected_options) = 'object'),
  quantity integer NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id, product_id, selection_key)
);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customer_profiles(user_id) ON DELETE RESTRICT,
  delivery_person_id uuid REFERENCES delivery_profiles(user_id) ON DELETE SET NULL,
  -- When the assigned delivery person accepted the order (the recipient is texted then).
  delivery_accepted_at timestamptz,
  -- Live tracking: assigned, within about 1 km, arrived (about 150 m).
  delivery_assigned_at timestamptz,
  driver_nearby_at timestamptz,
  driver_arrived_at timestamptz,
  order_number text NOT NULL UNIQUE,
  status order_status NOT NULL DEFAULT 'placed',
  tracking_number text,
  -- Currency the buyer pays in. Prices and subtotal are always in birr.
  currency char(3) NOT NULL DEFAULT 'ETB',
  subtotal numeric(12, 2) NOT NULL CHECK (subtotal >= 0),
  amount_due numeric(12, 2),
  exchange_rate numeric(12, 4),
  exchange_rate_date date,
  buyer_country char(2),
  payment_status text NOT NULL DEFAULT 'unpaid'
    CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'cancelled')),
  paid_at timestamptz,
  placed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE phone_verifications
  ADD CONSTRAINT phone_verifications_order_fk
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;

CREATE INDEX orders_customer_placed_idx ON orders(customer_id, placed_at DESC);
CREATE INDEX orders_status_placed_idx ON orders(status, placed_at DESC);

CREATE TABLE order_deliveries (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  recipient_name text NOT NULL,
  phone text NOT NULL,
  address_line_1 text NOT NULL,
  address_line_2 text,
  city text NOT NULL,
  region text NOT NULL,
  postal_code text NOT NULL,
  country text NOT NULL,
  -- Optional map pin for the delivery spot.
  latitude double precision,
  longitude double precision,
  -- Set when the recipient confirms or corrects the spot from their SMS link.
  location_confirmed_at timestamptz,
  CONSTRAINT order_deliveries_map_pin_check CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude IS NOT NULL AND longitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  )
);

CREATE TABLE order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price > 0),
  -- Pieces, or kilograms when sale_unit is 'kg'.
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  sale_unit text NOT NULL DEFAULT 'piece' CONSTRAINT order_items_sale_unit_check CHECK (sale_unit IN ('piece', 'kg')),
  image_reference text NOT NULL,
  selected_options jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(selected_options) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_items_order_id_idx ON order_items(order_id);

CREATE TABLE user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid REFERENCES app_users(id) ON DELETE CASCADE,
  recipient_role account_role,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied', 'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived')),
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CHECK (
    (recipient_user_id IS NOT NULL AND recipient_role IS NULL) OR
    (recipient_user_id IS NULL AND recipient_role IS NOT NULL)
  )
);

CREATE INDEX user_notifications_user_unread_idx
  ON user_notifications(recipient_user_id, created_at DESC)
  WHERE read_at IS NULL;
CREATE INDEX user_notifications_role_unread_idx
  ON user_notifications(recipient_role, created_at DESC)
  WHERE read_at IS NULL;

CREATE TABLE order_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  previous_status order_status,
  status order_status NOT NULL,
  tracking_number text,
  note text,
  changed_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_status_events_order_created_idx
  ON order_status_events(order_id, created_at);

-- A required unique order reference prevents stand-alone gift uploads and
-- limits the current checkout flow to one message per order.
CREATE TABLE gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  recipient_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  recipient_name text NOT NULL,
  note text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  unlock_at timestamptz NOT NULL,
  media_type gift_media_type NOT NULL,
  media_content_type text NOT NULL,
  media_file_name text NOT NULL,
  media_storage_key text NOT NULL,
  media_data_base64 text NOT NULL,
  media_size_bytes bigint NOT NULL CHECK (media_size_bytes > 0),
  opened_at timestamptz,
  -- Short code sent to the recipient by SMS and printed under the QR (see /scan).
  message_code text UNIQUE,
  -- When the recipient was texted that a gift is on the way.
  recipient_notified_at timestamptz,
  notify_recipient boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gifts_recipient_unlock_idx ON gifts(recipient_user_id, unlock_at);

-- Thank-you replies the recipient sends back after opening the message.
CREATE TABLE gift_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  -- A text-only thank-you has no media; a voice thank-you may also carry a note.
  note text NOT NULL DEFAULT '',
  media_type gift_media_type,
  media_content_type text,
  media_file_name text,
  media_data_base64 text,
  media_size_bytes bigint CHECK (media_size_bytes > 0),
  seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gift_replies_content_check CHECK (
    (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
       AND media_data_base64 IS NOT NULL AND media_size_bytes IS NOT NULL)
    OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
       AND media_data_base64 IS NULL AND media_size_bytes IS NULL AND btrim(note) <> '')
  )
);

CREATE INDEX gift_replies_gift_created_idx ON gift_replies(gift_id, created_at);

CREATE TABLE gift_unlock_attempts (
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gift_unlock_attempts_recent_idx
  ON gift_unlock_attempts(gift_id, user_id, attempted_at DESC);

-- One-time codes texted to the recipient when they scan the QR on the parcel;
-- the code opens the gift message.
CREATE TABLE gift_open_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gift_open_codes_gift_created_idx ON gift_open_codes(gift_id, created_at DESC);

CREATE TABLE gift_access_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  phone_e164 text,
  succeeded boolean NOT NULL DEFAULT false,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gift_access_attempts_recent_idx
  ON gift_access_attempts(gift_id, attempted_at DESC);

CREATE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER app_users_set_updated_at
  BEFORE UPDATE ON app_users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER customer_profiles_set_updated_at
  BEFORE UPDATE ON customer_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER products_set_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER carts_set_updated_at
  BEFORE UPDATE ON carts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER cart_items_set_updated_at
  BEFORE UPDATE ON cart_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER orders_set_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;

-- Chapa payments and National Bank of Ethiopia USD rates.
CREATE TABLE payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'chapa',
  tx_ref text NOT NULL UNIQUE,
  currency char(3) NOT NULL CHECK (currency IN ('ETB', 'USD')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  exchange_rate numeric(12, 4),
  exchange_rate_date date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  provider_reference text,
  checkout_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz
);
CREATE INDEX payment_attempts_order_idx ON payment_attempts(order_id, created_at DESC);

CREATE TABLE exchange_rates (
  rate_date date NOT NULL,
  currency char(3) NOT NULL,
  buying numeric(14, 4) NOT NULL,
  selling numeric(14, 4) NOT NULL,
  weighted_average numeric(14, 4) NOT NULL,
  source text NOT NULL DEFAULT 'NBE',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (rate_date, currency)
);



-- Word cards (Admin -> Word cards); see migrations/015-word-cards.sql.
CREATE TABLE IF NOT EXISTS word_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text NOT NULL DEFAULT '',
  word text NOT NULL CHECK (btrim(word) <> ''),
  sound text NOT NULL DEFAULT '',
  meaning_en text NOT NULL DEFAULT '',
  meaning_am text NOT NULL DEFAULT '',
  occasion_en text NOT NULL DEFAULT '',
  occasion_am text NOT NULL DEFAULT '',
  note text NOT NULL CHECK (btrim(note) <> ''),
  gloss text NOT NULL DEFAULT '',
  colour text NOT NULL DEFAULT 'green' CHECK (colour IN ('green', 'red', 'blue', 'gold')),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS word_cards_order_idx ON word_cards(sort_order, created_at);

-- Each delivery person's last known position (live tracking; migrations/016).
CREATE TABLE IF NOT EXISTS delivery_positions (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- See migrations/017-music-cards.sql.
-- Music cards: songs admins add (Admin -> Music cards). Each may sit under a word
-- card (ፍቅር, ናፍቆት, ...) as its category. Customers send a song with a gift; the
-- recipient hears it and reads its lyrics after opening.
CREATE TABLE IF NOT EXISTS music_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (btrim(title) <> ''),
  artist text NOT NULL DEFAULT '',
  word_card_id uuid REFERENCES word_cards(id) ON DELETE SET NULL,
  lyrics text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  audio_content_type text NOT NULL CHECK (audio_content_type LIKE 'audio/%'),
  audio_file_name text NOT NULL,
  audio_data bytea NOT NULL,
  audio_size_bytes integer NOT NULL CHECK (audio_size_bytes > 0),
  audio_updated_at timestamptz NOT NULL DEFAULT now(),
  -- Only a clip of the uploaded song is stored, at most half of it, chosen by the
  -- admin: how long it plays, how long the original was, and where the clip starts.
  audio_seconds real,
  original_seconds real,
  clip_start_seconds real,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS music_cards_order_idx ON music_cards(sort_order, created_at);

-- A gift carries a recorded video or voice message, a song, or both. A song that
-- was sent can't be deleted (hide it instead), so recipients can still play it.
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS music_card_id uuid REFERENCES music_cards(id) ON DELETE RESTRICT;
ALTER TABLE gifts ALTER COLUMN media_type DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_content_type DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_file_name DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_storage_key DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_data_base64 DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_size_bytes DROP NOT NULL;
ALTER TABLE gifts DROP CONSTRAINT IF EXISTS gifts_content_check;
ALTER TABLE gifts ADD CONSTRAINT gifts_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND media_data_base64 IS NOT NULL AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_size_bytes IS NULL AND music_card_id IS NOT NULL)
);

-- Packages (migration 019).
CREATE TABLE IF NOT EXISTS packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  image_url text NOT NULL DEFAULT '',
  tag text CHECK (tag IS NULL OR char_length(tag) <= 30),
  -- The package price for the amounts below (usually a little under the items' total).
  price numeric(12, 2) NOT NULL CHECK (price > 0),
  -- Asbeza-style: the customer may enter a budget and the amounts scale to fit it.
  allow_budget boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS packages_order_idx ON packages(sort_order, created_at);
CREATE TABLE IF NOT EXISTS package_items (
  package_id uuid NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  -- Pieces, or kilograms for products sold by the kg.
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (package_id, product_id)
);
-- A package in an order is one line (product_id NULL) priced per package; its
-- contents (per package) are kept so stock, deliveries and receipts can list them.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS package_id uuid REFERENCES packages(id) ON DELETE SET NULL;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS package_contents jsonb
  CHECK (package_contents IS NULL OR jsonb_typeof(package_contents) = 'array');

-- Shipping fee (migration 020).
CREATE TABLE IF NOT EXISTS shipping_settings (
  -- One row only.
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  initial_price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (initial_price >= 0),
  price_per_km numeric(12, 2) NOT NULL DEFAULT 0 CHECK (price_per_km >= 0),
  -- The shop: distances are measured from here.
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (price_per_km = 0 OR latitude IS NOT NULL)
);
-- In birr, like subtotal. amount_due covers subtotal + shipping_fee in the buyer's currency.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0);
-- Straight-line distance charged for; empty when the distance didn't matter.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_km numeric(8, 1);

-- GIFs and short videos of products (migration 021).
CREATE TABLE IF NOT EXISTS product_media (
  -- The address the shop uses: /api/product-media/<uuid>.<gif|mp4|webm>
  path text PRIMARY KEY,
  content_type text NOT NULL CHECK (content_type IN ('image/gif', 'video/mp4', 'video/webm')),
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Already-compressed files: kept as they are, so pieces of a video can be read quickly.
ALTER TABLE product_media ALTER COLUMN data SET STORAGE EXTERNAL;

-- The GIF made from a product's photos (migration 022).
ALTER TABLE products ADD COLUMN IF NOT EXISTS animation text;

-- Holiday sale (migration 023).
CREATE TABLE IF NOT EXISTS holiday_sale (
  -- One row only.
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  name text NOT NULL,
  name_am text NOT NULL DEFAULT '',
  percent integer NOT NULL CHECK (percent BETWEEN 1 AND 90),
  -- First and last day, in Ethiopian time.
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
-- Everything in these categories is on sale, except the excluded products.
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS category_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS excluded_product_ids uuid[] NOT NULL DEFAULT '{}';
-- Whether the shop's ready-made packages are on sale too.
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS packages boolean NOT NULL DEFAULT false;
-- The wish customers see with the sale ("Merry Christmas!"), in English and Amharic.
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS greeting text NOT NULL DEFAULT '';
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS greeting_am text NOT NULL DEFAULT '';
-- The look of the sale: one of the templates in app/lib/saleTemplates.ts.
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS template text NOT NULL DEFAULT 'tilet';
-- The admin's own template: border pattern and three colours; null until one is made.
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS custom_look json;
-- The sale an order was placed in. Its item prices already have the percent taken off.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS sale_name text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS sale_percent integer;

-- Telling customers about the sale (migration 024).
-- A sale notification belongs to no order, and has its own Amharic text.
ALTER TABLE user_notifications ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS message_am text;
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
-- Off once the customer uses the "stop sale emails" link.
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS sale_emails boolean NOT NULL DEFAULT true;
-- When customers were told about the sale; empty again when its name, percent or dates change.
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS notified_at timestamptz;
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS email_error text;
-- Who the current sale is emailed to, and how far that got.
CREATE TABLE IF NOT EXISTS sale_email_queue (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  claimed_at timestamptz,
  sent_at timestamptz,
  failed_at timestamptz
);

-- Who each product and package suits, for "Help me choose" on the shop:
-- { sex, ageFrom, ageTo, relations, occasions, interests }; null: not set, suits everyone.
ALTER TABLE products ADD COLUMN IF NOT EXISTS gift_fit jsonb;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS gift_fit jsonb;

-- Service owners (spa, hair, photography…): accounts the admin creates, with their service type.
CREATE TABLE IF NOT EXISTS service_owner_profiles (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  business_name text NOT NULL CHECK (btrim(business_name) <> ''),
  service_type text NOT NULL CHECK (btrim(service_type) <> ''),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- What they offer. With included_service_ids it is a package of their own services.
CREATE TABLE IF NOT EXISTS services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES service_owner_profiles(user_id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  description text NOT NULL DEFAULT '',
  price numeric(12, 2) NOT NULL CHECK (price > 0),
  images text[] NOT NULL,
  included_service_ids uuid[] NOT NULL DEFAULT '{}',
  address_line_1 text NOT NULL,
  city text NOT NULL,
  region text NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  -- 0 = Sunday … 6 = Saturday; times are Ethiopian local time, "09:00".
  open_days integer[] NOT NULL,
  open_from text NOT NULL,
  open_to text NOT NULL,
  duration_minutes integer,
  is_active boolean NOT NULL DEFAULT true,
  hidden_by_admin boolean NOT NULL DEFAULT false,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS services_owner_idx ON services(owner_id, created_at DESC);
-- A booked service: one per order, with a copy of what was booked. The order's delivery
-- address is the service's place, where the flower or other products are brought.
CREATE TABLE IF NOT EXISTS service_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  owner_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  service_name text NOT NULL,
  business_name text NOT NULL,
  business_phone text NOT NULL,
  service_type text NOT NULL,
  includes text[] NOT NULL DEFAULT '{}',
  price numeric(12, 2) NOT NULL,
  starts_at timestamptz NOT NULL,
  for_self boolean NOT NULL DEFAULT false,
  -- Texted to the recipient, who shows it at the service.
  service_code text NOT NULL UNIQUE,
  text_recipient boolean NOT NULL DEFAULT true,
  announced_at timestamptz,
  recipient_texted_at timestamptz,
  status text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'done')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_bookings_owner_idx ON service_bookings(owner_id, starts_at);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS is_service boolean NOT NULL DEFAULT false;

-- The person who had the service rates it, with the link in the SMS sent when it is done.
-- The owner never sees that link: they know the service code, so it can't be enough to rate.
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS rating_token text;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS stars integer CHECK (stars BETWEEN 1 AND 5);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS review text;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS rated_at timestamptz;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS review_hidden boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS service_bookings_rated_idx ON service_bookings(service_id, rated_at DESC) WHERE stars IS NOT NULL;
-- A service owner's own sale: a percent off all or some of their services between two days.
CREATE TABLE IF NOT EXISTS service_sales (
  owner_id uuid PRIMARY KEY REFERENCES service_owner_profiles(user_id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  name_am text NOT NULL DEFAULT '',
  percent integer NOT NULL CHECK (percent BETWEEN 1 AND 90),
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  enabled boolean NOT NULL DEFAULT true,
  -- Empty: all their services, also ones added later.
  service_ids uuid[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Mesbo checks every service before customers see it, and adds one amount, the same for
-- every service, to the owner's price. Services that were already on sale count as approved.
CREATE TABLE IF NOT EXISTS service_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  admin_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (admin_fee >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO service_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
-- Not used: Mesbo's amount is service_settings.admin_fee for every service.
ALTER TABLE services ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (admin_fee >= 0);
ALTER TABLE services ADD COLUMN IF NOT EXISTS approved_at timestamptz DEFAULT now();
ALTER TABLE services ALTER COLUMN approved_at DROP DEFAULT;
-- Why it wasn't approved; the owner sees it. Empty while waiting or approved.
ALTER TABLE services ADD COLUMN IF NOT EXISTS review_note text;
-- Approved at least once, so a change made after that shows as "changed" to the admin.
ALTER TABLE services ADD COLUMN IF NOT EXISTS was_approved boolean NOT NULL DEFAULT false;
UPDATE services SET was_approved = true WHERE approved_at IS NOT NULL AND NOT was_approved;
-- What a booking pays the owner, and what Mesbo added (empty for older bookings: all the owner's).
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS owner_price numeric(12, 2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2);

-- The shop products an owner offers with a service. Customers may add them to the booking, or not.
ALTER TABLE services ADD COLUMN IF NOT EXISTS product_ids uuid[] NOT NULL DEFAULT '{}';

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
-- Money an owner asked to take out. Held while waiting; it leaves their balance when sent.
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

-- Shop owners' and service owners' papers: a business licence and a national ID (a photo or
-- a PDF). They can add products or services, and customers can buy them, only once the admin
-- has checked both.
CREATE TABLE IF NOT EXISTS owner_documents (
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('licence', 'national_id')),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'application/pdf')),
  file_name text NOT NULL,
  data_base64 text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, kind)
);
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS documents_status text NOT NULL DEFAULT 'missing'
  CHECK (documents_status IN ('missing', 'waiting', 'approved', 'not-approved'));
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS documents_note text;
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS documents_checked_at timestamptz;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS documents_status text NOT NULL DEFAULT 'missing'
  CHECK (documents_status IN ('missing', 'waiting', 'approved', 'not-approved'));
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS documents_note text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS documents_checked_at timestamptz;
-- Papers sent before service owners had them too were kept in shop_owner_documents.
DO $$ BEGIN
  IF to_regclass('shop_owner_documents') IS NOT NULL THEN
    INSERT INTO owner_documents (owner_id, kind, content_type, file_name, data_base64, size_bytes, uploaded_at)
    SELECT owner_id, kind, content_type, file_name, data_base64, size_bytes, uploaded_at FROM shop_owner_documents
    ON CONFLICT (owner_id, kind) DO NOTHING;
    DROP TABLE shop_owner_documents;
  END IF;
END $$;
-- Admins: none of these rows means full access. A row limits an admin to these parts of the
-- admin area (see app/lib/adminAccess.ts); only full admins give or change admin access.
CREATE TABLE IF NOT EXISTS admin_permissions (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  areas text[] NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL
);
-- What Google Gemini thought of an uploaded national ID (an opinion for the admin, who decides).
ALTER TABLE owner_documents ADD COLUMN IF NOT EXISTS ai_check jsonb;
ALTER TABLE owner_documents ADD COLUMN IF NOT EXISTS ai_checked_at timestamptz;
-- Which version of Mesbo's seller policy the owner agreed to, and when.
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS policy_version text;
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS policy_agreed_at timestamptz;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS policy_version text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS policy_agreed_at timestamptz;
-- Why the admin turned an owner off (after a report), shown to the owner.
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS off_reason text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS off_reason text;
-- Products of owners whose papers aren't checked yet are not for sale.
UPDATE products SET is_active = false
 WHERE owner_id IS NOT NULL AND is_active
   AND NOT EXISTS (SELECT 1 FROM shop_owner_profiles owners WHERE owners.user_id = products.owner_id AND owners.documents_status = 'approved');
-- Buyers rate a shop owner's product once their order is delivered; the admin can hide one.
CREATE TABLE IF NOT EXISTS shop_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  stars integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
  review text,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, product_id)
);
CREATE INDEX IF NOT EXISTS shop_ratings_product_idx ON shop_ratings(product_id, updated_at DESC) WHERE NOT hidden;
CREATE INDEX IF NOT EXISTS shop_ratings_owner_idx ON shop_ratings(owner_id, updated_at DESC);
-- A customer reports a shop owner or service owner they bought from; the admin answers it.
CREATE TABLE IF NOT EXISTS owner_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  owner_kind text NOT NULL CHECK (owner_kind IN ('shop', 'service')),
  business_name text NOT NULL,
  reporter_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('not-as-described', 'poor-quality', 'not-delivered', 'rude-or-unsafe', 'fraud', 'other')),
  details text NOT NULL CHECK (btrim(details) <> ''),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  action text CHECK (action IN ('none', 'warned', 'hidden', 'suspended')),
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  UNIQUE (order_id, owner_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS owner_reports_open_idx ON owner_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS owner_reports_owner_idx ON owner_reports(owner_id);

-- Mesbo's service charge is added once on the whole bag, from its total (migration 033):
-- products show their own price, and each order keeps the charge it paid.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_charge numeric(12, 2) NOT NULL DEFAULT 0 CHECK (service_charge >= 0);
UPDATE products SET price = owner_price WHERE owner_id IS NOT NULL AND owner_price IS NOT NULL AND price <> owner_price;

-- A booked service is charged by bands of its price too (a fixed amount below the low limit, a
-- percent up to the high limit, a fixed amount above), added at checkout; services show the
-- owner's own price. The bands start as the one amount Mesbo used to add to every service.
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS low_limit numeric(12, 2) CHECK (low_limit > 0);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS low_fee numeric(12, 2) CHECK (low_fee >= 0);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS service_percent numeric(5, 2) CHECK (service_percent BETWEEN 0 AND 100);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS high_limit numeric(12, 2) CHECK (high_limit > 0);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS high_fee numeric(12, 2) CHECK (high_fee >= 0);
UPDATE service_settings SET low_limit = 10000000, low_fee = admin_fee, service_percent = 0, high_limit = 10000000, high_fee = admin_fee
 WHERE low_limit IS NULL;

-- Files in Cloudflare R2 (migration 034).

ALTER TABLE gift_replies ADD COLUMN IF NOT EXISTS media_storage_key text;
ALTER TABLE owner_documents ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE owner_documents ALTER COLUMN data_base64 DROP NOT NULL;
ALTER TABLE owner_documents DROP CONSTRAINT IF EXISTS owner_documents_file_check;
ALTER TABLE owner_documents ADD CONSTRAINT owner_documents_file_check CHECK (data_base64 IS NOT NULL OR storage_key IS NOT NULL);
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS receipt_storage_key text;
ALTER TABLE music_cards ADD COLUMN IF NOT EXISTS audio_storage_key text;
ALTER TABLE music_cards ALTER COLUMN audio_data DROP NOT NULL;
ALTER TABLE music_cards DROP CONSTRAINT IF EXISTS music_cards_audio_check;
ALTER TABLE music_cards ADD CONSTRAINT music_cards_audio_check CHECK (audio_data IS NOT NULL OR audio_storage_key IS NOT NULL);
ALTER TABLE product_media ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE product_media ALTER COLUMN data DROP NOT NULL;
ALTER TABLE product_media DROP CONSTRAINT IF EXISTS product_media_file_check;
ALTER TABLE product_media ADD CONSTRAINT product_media_file_check CHECK (data IS NOT NULL OR storage_key IS NOT NULL);

ALTER TABLE gifts DROP CONSTRAINT IF EXISTS gifts_content_check;
ALTER TABLE gifts ADD CONSTRAINT gifts_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND (media_data_base64 IS NOT NULL OR media_storage_key IS NOT NULL) AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_storage_key IS NULL AND media_size_bytes IS NULL AND music_card_id IS NOT NULL));
ALTER TABLE gift_replies DROP CONSTRAINT IF EXISTS gift_replies_content_check;
ALTER TABLE gift_replies ADD CONSTRAINT gift_replies_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND (media_data_base64 IS NOT NULL OR media_storage_key IS NOT NULL) AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_storage_key IS NULL AND media_size_bytes IS NULL AND btrim(note) <> ''));

-- Every notification is also emailed to its person (migration 035).
-- Notifications from before this get emailed_at = now(), so the old ones are not sent.
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS emailed_at timestamptz DEFAULT now();
ALTER TABLE user_notifications ALTER COLUMN emailed_at DROP DEFAULT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS email_result text;
CREATE INDEX IF NOT EXISTS user_notifications_email_waiting_idx
  ON user_notifications(created_at) WHERE emailed_at IS NULL;
-- Off once the person uses "Stop these emails" or turns it off in their profile.
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS notification_emails boolean NOT NULL DEFAULT true;

-- Notifications also sent by the Telegram bot (migration 037).
-- Notifications from before this get telegram_at = now(), so the old ones are not sent.
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS telegram_at timestamptz DEFAULT now();
ALTER TABLE user_notifications ALTER COLUMN telegram_at DROP DEFAULT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS telegram_result text;
CREATE INDEX IF NOT EXISTS user_notifications_telegram_waiting_idx
  ON user_notifications(created_at) WHERE telegram_at IS NULL;
-- Off after /stop in the bot or in the profile.
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS telegram_notifications boolean NOT NULL DEFAULT true;

-- Each shop's and service business's own public page: its address, description, picture and
-- background (migration 038).
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_about text NOT NULL DEFAULT '';
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_photo text;
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_cover text;
CREATE UNIQUE INDEX IF NOT EXISTS shop_owner_profiles_page_idx ON shop_owner_profiles(page_id);
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_about text NOT NULL DEFAULT '';
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_photo text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_cover text;
CREATE UNIQUE INDEX IF NOT EXISTS service_owner_profiles_page_idx ON service_owner_profiles(page_id);

-- The name on the bank account money is sent to, and the codes that confirm a withdrawal. A code
-- belongs to one withdrawal's amount and account (migration 039).
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS account_name text;
CREATE TABLE IF NOT EXISTS withdrawal_codes (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('shop', 'service')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  method text NOT NULL,
  account text NOT NULL,
  account_name text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS withdrawal_codes_owner_idx ON withdrawal_codes(owner_id, created_at DESC);

-- The cities Mesob delivers to, set in Admin → Shipping: a centre and how far from it (migration 040).
CREATE TABLE IF NOT EXISTS delivery_cities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_am text NOT NULL DEFAULT '',
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_km numeric(5, 1) NOT NULL CHECK (radius_km > 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS delivery_cities_name_idx ON delivery_cities(lower(name));
INSERT INTO delivery_cities (name, name_am, latitude, longitude, radius_km)
  SELECT 'Addis Ababa', 'አዲስ አበባ', 9.0108, 38.7613, 25 WHERE NOT EXISTS (SELECT 1 FROM delivery_cities);

-- Migration 041
-- Shop owners' own sales, owners' sales at the top of the home page, shop owners' packages,
-- and music categories with the musicians' pictures.

-- A shop owner's own sale: a percent off all or some of their products and packages. One at a
-- time, like service_sales. The owner earns the sale price.
CREATE TABLE IF NOT EXISTS shop_owner_sales (
  owner_id uuid PRIMARY KEY REFERENCES shop_owner_profiles(user_id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  name_am text NOT NULL DEFAULT '',
  percent integer NOT NULL CHECK (percent BETWEEN 1 AND 90),
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  enabled boolean NOT NULL DEFAULT true,
  -- Products and packages. Empty: everything they sell, also what they add later.
  item_ids uuid[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The owners' sales Mesob chose to show at the top of the home page, each in a template. A sale
-- its owner changes leaves the home page until it is chosen again.
CREATE TABLE IF NOT EXISTS home_sales (
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('shop', 'service')),
  template text NOT NULL DEFAULT 'tilet',
  custom_look jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, kind)
);

-- Packages made by shop owners, of their own products. Mesob checks them like products:
-- is_active is worked out from owner_active, the approval and the owner's account.
ALTER TABLE packages ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES shop_owner_profiles(user_id) ON DELETE CASCADE;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS owner_active boolean NOT NULL DEFAULT true;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS review_note text;
CREATE INDEX IF NOT EXISTS packages_owner_idx ON packages(owner_id) WHERE owner_id IS NOT NULL;

-- A package's price is shared between its products, which rarely comes out in whole cents.
ALTER TABLE shop_sales ALTER COLUMN owner_price TYPE numeric(18, 6);
ALTER TABLE shop_sales ALTER COLUMN customer_price TYPE numeric(18, 6);

-- Music categories the admin writes. The word cards that were used as categories carry over
-- under the same id.
CREATE TABLE IF NOT EXISTS music_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  name_am text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS music_categories_name_idx ON music_categories(lower(name));
ALTER TABLE music_cards ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES music_categories(id) ON DELETE SET NULL;
-- The musician's picture, shown on the music card.
ALTER TABLE music_cards ADD COLUMN IF NOT EXISTS artist_photo text;
INSERT INTO music_categories (id, name, name_am, sort_order)
  SELECT id, COALESCE(NULLIF(btrim(meaning_en), ''), word), word, sort_order FROM word_cards
   WHERE id IN (SELECT word_card_id FROM music_cards WHERE word_card_id IS NOT NULL)
  ON CONFLICT DO NOTHING;
UPDATE music_cards SET category_id = word_card_id, word_card_id = NULL
 WHERE word_card_id IN (SELECT id FROM music_categories);

-- Migration 042
-- How a customer pays: Payo (telebirr or a bank transfer, in Ethiopia) or Chapa. Paying by Chapa
-- in Ethiopia adds Chapa's transaction fee, which the admin sets (Admin → Charges & shipping).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method text CHECK (payment_method IN ('payo', 'chapa'));
-- Birr added for the payment (Chapa's fee); part of what the customer pays, not of the shop's sales.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (payment_fee >= 0);
UPDATE orders SET payment_method = 'chapa'
 WHERE payment_method IS NULL AND EXISTS (SELECT 1 FROM payment_attempts WHERE payment_attempts.order_id = orders.id);
-- Payo's own id for the order (its webhook names it).
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS provider_order_id text;
CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_provider_order_idx
  ON payment_attempts(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS payment_settings (
  -- One row only.
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  chapa_local_fee_percent numeric(5, 2) NOT NULL DEFAULT 3.5 CHECK (chapa_local_fee_percent BETWEEN 0 AND 10),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO payment_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

-- Migration 043
-- Customer support: customers (and owners and delivery people) write to Mesob; the support team
-- (full admins and admins given "Customer support") answer. One conversation per question.
CREATE TABLE IF NOT EXISTS support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 2 AND 120),
  -- The order it is about, if any.
  order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  -- Who on the team is answering it; nobody yet when NULL.
  assigned_to uuid REFERENCES app_users(id) ON DELETE SET NULL,
  -- Whose turn it is: the team's after the customer writes, the customer's after an answer.
  waiting_on text NOT NULL DEFAULT 'support' CHECK (waiting_on IN ('support', 'customer')),
  customer_read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The last message.
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_conversations_queue_idx ON support_conversations(status, waiting_on, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_customer_idx ON support_conversations(customer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_assigned_idx ON support_conversations(assigned_to, status);
CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  from_support boolean NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  -- The moment it was written (not the transaction's start), so the order is exact.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS support_messages_conversation_idx ON support_messages(conversation_id, created_at);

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

-- Looks for the home page (one per event: Genna, Valentine's…), made in Admin → Home page: any of
-- its fixed words (English and Amharic), its pictures and its colours. At most one is live; with
-- none live the home page shows its built-in look.
CREATE TABLE IF NOT EXISTS home_looks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  content jsonb NOT NULL DEFAULT '{}',
  live boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS home_looks_one_live ON home_looks (live) WHERE live;
-- Replaced by home_looks before it was ever used.
DROP TABLE IF EXISTS home_story;

-- Migration 046
-- Cities: admins limited to some delivery cities, and the city of each shop and delivery person.
-- An admin limited to cities sees only orders whose recipient is in those cities, and only the
-- delivery people, support messages and shop and service owners there. Empty means every city.
ALTER TABLE admin_permissions ADD COLUMN IF NOT EXISTS city_ids uuid[] NOT NULL DEFAULT '{}';
-- The delivery city a shop is in (the owner chooses it); its products come first for customers there.
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS city_id uuid REFERENCES delivery_cities(id) ON DELETE SET NULL;
-- The delivery city a delivery person works in.
ALTER TABLE delivery_profiles ADD COLUMN IF NOT EXISTS city_id uuid REFERENCES delivery_cities(id) ON DELETE SET NULL;
-- Shops and delivery people from before cities count as being in the first city (Addis Ababa).
UPDATE shop_owner_profiles SET city_id = (SELECT id FROM delivery_cities ORDER BY created_at, name LIMIT 1) WHERE city_id IS NULL;
UPDATE delivery_profiles SET city_id = (SELECT id FROM delivery_cities ORDER BY created_at, name LIMIT 1) WHERE city_id IS NULL;

-- Migration 047
-- Delivery by size: each product has a parcel size (small, medium, large, xl), and Admin → Charges &
-- shipping sets a starting price and a price per km for each. Small uses initial_price and
-- price_per_km as before; sizes holds the others, e.g. {"large": {"initialPrice": 150, "pricePerKm": 20}}.
ALTER TABLE products ADD COLUMN IF NOT EXISTS parcel text NOT NULL DEFAULT 'small';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_parcel_check') THEN
    ALTER TABLE products ADD CONSTRAINT products_parcel_check CHECK (parcel IN ('small', 'medium', 'large', 'xl'));
  END IF;
END $$;
ALTER TABLE shipping_settings ADD COLUMN IF NOT EXISTS sizes jsonb NOT NULL DEFAULT '{}';

-- Migration 048
-- More ways to sell (migration 048): counted units (piece, pair, box, dozen, bunch, set) in whole
-- numbers, and measured ones in steps: kg (0.25, 0.5, 1), g counted in 100 g (0.5, 1), litre
-- (0.25, 0.5, 1) and metre (0.5, 1). A product's choices (sizes such as Small, Big or 1 L, 2 L)
-- may each have their own price; NULL: the product's price.
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_sale_unit_check;
ALTER TABLE products ADD CONSTRAINT products_sale_unit_check CHECK (
  (sale_unit IN ('piece', 'pair', 'box', 'dozen', 'bunch', 'set') AND unit_step = 1)
  OR (sale_unit IN ('kg', 'l') AND unit_step IN (0.25, 0.5, 1))
  OR (sale_unit IN ('g', 'm') AND unit_step IN (0.5, 1)));
ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_sale_unit_check;
ALTER TABLE order_items ADD CONSTRAINT order_items_sale_unit_check
  CHECK (sale_unit IN ('piece', 'pair', 'box', 'dozen', 'bunch', 'set', 'kg', 'g', 'l', 'm'));
ALTER TABLE product_size_options ADD COLUMN IF NOT EXISTS price numeric(12, 2) CHECK (price IS NULL OR price > 0);

-- Migration 049
-- Stock for each choice (migration 049): a product's choices (shoe sizes 38, 39…, S, M, L) may each
-- count their own stock; the product's stock is then their total. NULL: the choice uses the product's stock.
ALTER TABLE product_size_options ADD COLUMN IF NOT EXISTS stock numeric(12, 3) CHECK (stock IS NULL OR stock >= 0);

-- Migration 050
-- Messages from Mesob (migration 050): a super admin writes to everyone, or to customers, the team,
-- delivery people, shop owners, service owners or dealers. Each person gets it as a notification
-- (in the bell, and by email or Telegram when they turned those on); the message is kept here.
CREATE TABLE IF NOT EXISTS admin_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sent_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  audiences text[] NOT NULL CHECK (cardinality(audiences) > 0),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  message_am text CHECK (message_am IS NULL OR char_length(message_am) BETWEEN 1 AND 1000),
  recipients integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_broadcasts_created_idx ON admin_broadcasts (created_at DESC);
ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied', 'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale', 'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed', 'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided', 'documents_submitted', 'documents_reviewed', 'shop_rated', 'owner_reported', 'report_decided', 'owner_warned', 'shop_documents_submitted', 'service_documents_submitted', 'shop_withdrawal_requested', 'service_withdrawal_requested', 'shop_policy_agreed', 'service_policy_agreed', 'shop_id_flagged', 'service_id_flagged', 'shop_rating_low', 'service_rating_low', 'shop_sold_out', 'product_sold_out', 'account_status', 'owner_updated', 'product_hidden', 'service_hidden', 'password_reset', 'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access', 'shop_page_cleared', 'service_page_cleared', 'package_submitted', 'package_reviewed', 'owner_sale_saved', 'support_message', 'support_reply', 'dealer_applied', 'dealer_decided', 'dealer_sale', 'dealer_withdrawal_requested', 'mesob_message'));

-- Migration 051
-- News for customers (migration 051): a new product in a category they bought from, or a shop's or
-- service's sale, near where they send gifts. Each customer gets at most one news notification in 12
-- hours (bell, and email or Telegram if they turned those on); what waits goes in the next one.
-- Products and sales that exist now count as told already (news_sent_at: the moment they were told).
ALTER TABLE products ADD COLUMN IF NOT EXISTS news_sent_at timestamptz DEFAULT now();
ALTER TABLE products ALTER COLUMN news_sent_at DROP DEFAULT;
ALTER TABLE shop_owner_sales ADD COLUMN IF NOT EXISTS news_sent_at timestamptz DEFAULT now();
ALTER TABLE shop_owner_sales ALTER COLUMN news_sent_at DROP DEFAULT;
ALTER TABLE service_sales ADD COLUMN IF NOT EXISTS news_sent_at timestamptz DEFAULT now();
ALTER TABLE service_sales ALTER COLUMN news_sent_at DROP DEFAULT;
CREATE TABLE IF NOT EXISTS customer_news (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('product', 'shop_sale', 'service_sale')),
  ref uuid NOT NULL,
  line text NOT NULL,
  line_am text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  PRIMARY KEY (user_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS customer_news_waiting_idx ON customer_news (user_id) WHERE sent_at IS NULL;
ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied', 'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale', 'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed', 'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided', 'documents_submitted', 'documents_reviewed', 'shop_rated', 'owner_reported', 'report_decided', 'owner_warned', 'shop_documents_submitted', 'service_documents_submitted', 'shop_withdrawal_requested', 'service_withdrawal_requested', 'shop_policy_agreed', 'service_policy_agreed', 'shop_id_flagged', 'service_id_flagged', 'shop_rating_low', 'service_rating_low', 'shop_sold_out', 'product_sold_out', 'account_status', 'owner_updated', 'product_hidden', 'service_hidden', 'password_reset', 'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access', 'shop_page_cleared', 'service_page_cleared', 'package_submitted', 'package_reviewed', 'owner_sale_saved', 'support_message', 'support_reply', 'dealer_applied', 'dealer_decided', 'dealer_sale', 'dealer_withdrawal_requested', 'mesob_message', 'shop_news'));

-- Migration 052
-- Messages from Mesob to particular people (migration 052): a super admin can also write to chosen
-- accounts. Their ids are kept with the message, so the history shows who got it.
ALTER TABLE admin_broadcasts ADD COLUMN IF NOT EXISTS people uuid[];

-- Migration 053
-- Mesob's extra on owners' prices (migration 053): the admin sets one percent for shop owners' products
-- and one for service owners' services. Customers see the price with it included; owners still get
-- their own price. A shop product's customer price (products.price) is its owner's price plus the
-- percent; choices and services add it when they are shown and sold.
CREATE TABLE IF NOT EXISTS mesob_markups (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  shop_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (shop_percent BETWEEN 0 AND 50),
  service_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (service_percent BETWEEN 0 AND 50),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO mesob_markups (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
UPDATE products SET price = round(products.owner_price * (1 + markups.shop_percent / 100), 2)
  FROM mesob_markups markups
 WHERE products.owner_id IS NOT NULL AND products.owner_price IS NOT NULL
   AND products.price <> round(products.owner_price * (1 + markups.shop_percent / 100), 2);

-- Migration 054
-- Rides to a booked service (migration 054): the buyer of a service can add a ride that takes the
-- recipient from where they are to the service, and home again if they like. Mesob's own drivers
-- (delivery people with a car of that class) give it. The admin sets each class's fare (one way) and
-- how far from the service a pickup may be; the recipient pins the pickup spot before the booking.
CREATE TABLE IF NOT EXISTS ride_classes (
  class text PRIMARY KEY CHECK (class IN ('economy', 'comfort', 'luxury')),
  fare numeric(12, 2) NOT NULL DEFAULT 0 CHECK (fare >= 0),
  max_km numeric(6, 1) NOT NULL DEFAULT 15 CHECK (max_km > 0 AND max_km <= 200),
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ride_classes (class, fare) VALUES ('economy', 250), ('comfort', 450), ('luxury', 900) ON CONFLICT (class) DO NOTHING;
-- The class of car a delivery person can give rides in (none: parcels only).
ALTER TABLE delivery_profiles ADD COLUMN IF NOT EXISTS vehicle_class text CHECK (vehicle_class IN ('economy', 'comfort', 'luxury'));
ALTER TABLE delivery_profiles ADD COLUMN IF NOT EXISTS vehicle_note text CHECK (vehicle_note IS NULL OR char_length(vehicle_note) <= 80);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ride_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (ride_fee >= 0);
CREATE TABLE IF NOT EXISTS service_rides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  class text NOT NULL CHECK (class IN ('economy', 'comfort', 'luxury')),
  round_trip boolean NOT NULL DEFAULT false,
  fare numeric(12, 2) NOT NULL CHECK (fare >= 0),
  max_km numeric(6, 1) NOT NULL,
  driver_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  pickup_latitude double precision,
  pickup_longitude double precision,
  pickup_address text CHECK (pickup_address IS NULL OR char_length(pickup_address) <= 200),
  pickup_km numeric(6, 1),
  pickup_at timestamptz,
  pickup_confirmed_at timestamptz,
  -- waiting: before pickup; to_service: on the way there; at_service: dropped off (waiting for the ride
  -- home, when there is one); going_home: on the way back; done; cancelled.
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'to_service', 'at_service', 'going_home', 'done', 'cancelled')),
  picked_up_at timestamptz,
  dropped_at timestamptz,
  home_picked_up_at timestamptz,
  done_at timestamptz,
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_rides_driver_idx ON service_rides (driver_id) WHERE status NOT IN ('done', 'cancelled');

-- Migration 055
-- The epoxy QR keepsake (migration 055): when a buyer adds a message to a gift, Mesob sets its QR code
-- in epoxy for the recipient. Its charge depends on the order's price: the admin sets up to 4 steps,
-- each "up to this total, this charge", the last one for anything above.
CREATE TABLE IF NOT EXISTS keepsake_charges (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  tiers jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO keepsake_charges (id, tiers)
VALUES (true, '[{"upTo":1000,"fee":150},{"upTo":3000,"fee":250},{"upTo":7000,"fee":350},{"upTo":null,"fee":500}]')
ON CONFLICT (id) DO NOTHING;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS keepsake_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (keepsake_fee >= 0);

-- Migration 056
-- About the customer (migration 056): sex and birth year, both optional, given on the Account page.
-- Only Admin → Sales uses them, added up by group, so Mesob sees who buys what.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS sex text CHECK (sex IN ('female', 'male'));
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS birth_year smallint CHECK (birth_year BETWEEN 1900 AND 2100);

-- Migration 057
-- Extra shipping (migration 057): when the delivery spot moves after the order was paid, the fee is
-- worked out again; if it is higher, the buyer pays the difference before the order can ship
-- (an order paid on delivery: the delivery person collects it).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS extra_shipping_due numeric(12, 2) NOT NULL DEFAULT 0 CHECK (extra_shipping_due >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS extra_shipping_paid numeric(12, 2) NOT NULL DEFAULT 0 CHECK (extra_shipping_paid >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS extra_shipping_km numeric(8, 1);
-- What a payment is for: the order, or extra shipping on it; etb_amount: the birr it covers.
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'order' CHECK (purpose IN ('order', 'extra_shipping'));
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS etb_amount numeric(12, 2);

-- Migration 058
-- Who an order is for (migration 058): for_self, the buyer is receiving it; otherwise it's a gift
-- for someone else. A gift without a gift message still texts the recipient a link to confirm
-- where to deliver it: recipient_code is that link's code (a gift message has its own code).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS for_self boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS recipient_code text UNIQUE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS notify_recipient boolean NOT NULL DEFAULT true;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS recipient_notified_at timestamptz;

-- Migration 059
-- The site footer (migration 059): contact numbers, emails, locations, social and other links,
-- set in Admin → Footer. One row; until it's saved the built-in footer shows.
CREATE TABLE IF NOT EXISTS site_footer (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  content jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Migration 060 (and the notification type date_reminder, added in db.ts NOTIFICATION_KINDS_SQL)
-- Dates to remember (migration 060): a customer's birthdays, anniversaries and holidays of the
-- people they love. A few days before each one, Mesob reminds them (notification, email, Telegram)
-- with a link to find a gift. month/day: the Gregorian date it comes back on every year.
CREATE TABLE IF NOT EXISTS customer_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  person_name text NOT NULL CHECK (char_length(person_name) BETWEEN 1 AND 60),
  occasion text NOT NULL CHECK (occasion IN ('birthday', 'anniversary', 'holiday', 'graduation', 'other')),
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 60),
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  day smallint NOT NULL CHECK (day BETWEEN 1 AND 31),
  remind_days smallint NOT NULL DEFAULT 7 CHECK (remind_days IN (1, 3, 7, 14)),
  -- The occurrence last reminded about, so each comes once a year.
  reminded_for date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_dates_user_idx ON customer_dates(user_id);

-- Migration 061
-- The wishlist (migration 061): products a customer saved with ♡ (Account → Saved).
CREATE TABLE IF NOT EXISTS customer_wishlist (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

-- Migration 062 (and the notification type referral_reward, in db.ts NOTIFICATION_KINDS_SQL)
-- Refer a friend (migration 062). Each customer can share their own invite code (a Mesob promo
-- code with referrer_id): a friend's first order gets friend_percent off. Once that order is paid
-- (or delivered, when paid on delivery), the inviter gets a one-time reward code only they can use
-- (for_user_id), reward_percent off, for reward_days. Set in Admin → Charges & shipping.
CREATE TABLE IF NOT EXISTS referral_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  active boolean NOT NULL DEFAULT true,
  friend_percent integer NOT NULL DEFAULT 10 CHECK (friend_percent BETWEEN 1 AND 50),
  reward_percent integer NOT NULL DEFAULT 10 CHECK (reward_percent BETWEEN 1 AND 50),
  reward_days integer NOT NULL DEFAULT 90 CHECK (reward_days BETWEEN 7 AND 365),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO referral_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS referrer_id uuid REFERENCES app_users(id) ON DELETE CASCADE;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS for_user_id uuid REFERENCES app_users(id) ON DELETE CASCADE;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS reward_for_order uuid UNIQUE REFERENCES orders(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS promo_codes_one_invite_per_user ON promo_codes(referrer_id) WHERE referrer_id IS NOT NULL;

-- Migration 063
-- Product reviews with photos (migration 063): buyers rate Mesob's own products too (no owner),
-- and add up to 3 photos to a rating. Admin → Reviews can hide any of them.
ALTER TABLE shop_ratings ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE shop_ratings ADD COLUMN IF NOT EXISTS photos text[] NOT NULL DEFAULT '{}';

-- Migration 064
-- Shop and service usernames (migration 064), like on Instagram: mesob…/@abebe.crafts.
-- One list for shops and services together. Existing owners get one from their business name;
-- new owners get one when their profile is made; they can change it in My page.
CREATE TABLE IF NOT EXISTS seller_usernames (
  username text PRIMARY KEY CHECK (username ~ '^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$' AND username !~ '\.\.'),
  kind text NOT NULL CHECK (kind IN ('shop', 'service')),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL DEFAULT now(),
  -- The owner picked it (not the one Mesob made from the business name): changes wait 14 days.
  chosen boolean NOT NULL DEFAULT false,
  UNIQUE (kind, user_id)
);
-- A first version of this table had no "chosen" column.
ALTER TABLE seller_usernames ADD COLUMN IF NOT EXISTS chosen boolean NOT NULL DEFAULT false;

-- A free username made from the business name (only its English letters and numbers);
-- names in Amharic get "shop" or "service" and a few characters of the account.
CREATE OR REPLACE FUNCTION mesob_new_username(p_kind text, p_user uuid, p_name text) RETURNS text AS $fn$
DECLARE
  base text := left(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '', 'g'), 24);
  candidate text;
  n integer := 1;
BEGIN
  SELECT username INTO candidate FROM seller_usernames WHERE kind = p_kind AND user_id = p_user;
  IF candidate IS NOT NULL THEN RETURN candidate; END IF;
  IF length(base) < 3 OR base ~ '^[0-9]+$' OR base LIKE '%mesob%' OR base IN ('admin', 'shop', 'shops', 'service', 'services', 'support', 'help', 'official') THEN
    base := p_kind || '.' || left(replace(p_user::text, '-', ''), 6);
  END IF;
  LOOP
    candidate := CASE WHEN n = 1 THEN base ELSE base || n::text END;
    INSERT INTO seller_usernames (username, kind, user_id) VALUES (candidate, p_kind, p_user) ON CONFLICT DO NOTHING;
    IF FOUND THEN RETURN candidate; END IF;
    -- Taken by someone else, or this owner got one at the same moment.
    SELECT username INTO candidate FROM seller_usernames WHERE kind = p_kind AND user_id = p_user;
    IF candidate IS NOT NULL THEN RETURN candidate; END IF;
    n := n + 1;
  END LOOP;
END
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION mesob_username_for_shop() RETURNS trigger AS $fn$
BEGIN PERFORM mesob_new_username('shop', NEW.user_id, NEW.business_name); RETURN NEW; END
$fn$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION mesob_username_for_service() RETURNS trigger AS $fn$
BEGIN PERFORM mesob_new_username('service', NEW.user_id, NEW.business_name); RETURN NEW; END
$fn$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS shop_owner_username ON shop_owner_profiles;
CREATE TRIGGER shop_owner_username AFTER INSERT ON shop_owner_profiles FOR EACH ROW EXECUTE FUNCTION mesob_username_for_shop();
DROP TRIGGER IF EXISTS service_owner_username ON service_owner_profiles;
CREATE TRIGGER service_owner_username AFTER INSERT ON service_owner_profiles FOR EACH ROW EXECUTE FUNCTION mesob_username_for_service();

SELECT mesob_new_username('shop', user_id, business_name) FROM shop_owner_profiles ORDER BY created_at;
SELECT mesob_new_username('service', user_id, business_name) FROM service_owner_profiles ORDER BY created_at;

-- Migration 065
-- The spend discount (migration 065): spend at least an amount in one order and Mesob takes a
-- percent off. The admin sets up to 4 steps; it starts off. Each order keeps what it took off.
CREATE TABLE IF NOT EXISTS spend_discounts (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  active boolean NOT NULL DEFAULT false,
  steps jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO spend_discounts (id, active, steps)
VALUES (true, false, '[{"from":2000,"percent":5},{"from":5000,"percent":10}]')
ON CONFLICT (id) DO NOTHING;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS spend_percent numeric(5, 2) CHECK (spend_percent > 0 AND spend_percent <= 90);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS spend_discount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (spend_discount >= 0);
