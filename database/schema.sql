-- Mesbo PostgreSQL starting schema.
-- Apply once to a new PostgreSQL 13+ database. Application secrets do not
-- belong in this schema. Current product and gift uploads are stored inline.

BEGIN;

CREATE TYPE auth_provider AS ENUM ('google', 'phone', 'email_password');
CREATE TYPE account_role AS ENUM ('customer', 'admin', 'delivery', 'service_owner');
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
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed'));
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

-- Mesbo checks every service before customers see it, and adds its own amount to the
-- owner's price. Services that were already on sale count as approved, with nothing added.
ALTER TABLE services ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (admin_fee >= 0);
ALTER TABLE services ADD COLUMN IF NOT EXISTS approved_at timestamptz DEFAULT now();
ALTER TABLE services ALTER COLUMN approved_at DROP DEFAULT;
-- Why it wasn't approved; the owner sees it. Empty while waiting or approved.
ALTER TABLE services ADD COLUMN IF NOT EXISTS review_note text;
-- What a booking pays the owner, and what Mesbo added (empty for older bookings: all the owner's).
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS owner_price numeric(12, 2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2);
