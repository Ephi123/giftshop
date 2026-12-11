import { Pool } from "pg";
import { DEFAULT_WORD_CARDS } from "../wordCards";

// Shipping fee: initial price + price per km from the shop (migration 020).
const SHIPPING_SQL = `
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
`;

// Who each product and package suits, for "Help me choose" (migration 025).
const GIFT_FIT_SQL = `
ALTER TABLE products ADD COLUMN IF NOT EXISTS gift_fit jsonb;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS gift_fit jsonb;
`;

// Holiday sale: a percent off chosen categories (migration 023), and telling customers
// about it (migration 024).
const HOLIDAY_SALE_SQL = `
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
`;

// GIFs and short videos of products (migration 021).
const PRODUCT_MEDIA_SQL = `
CREATE TABLE IF NOT EXISTS product_media (
  -- The address the shop uses: /api/product-media/<uuid>.<gif|mp4|webm>
  path text PRIMARY KEY,
  content_type text NOT NULL CHECK (content_type IN ('image/gif', 'video/mp4', 'video/webm')),
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Already-compressed files: kept as they are, so pieces of a video can be read quickly.
ALTER TABLE product_media ALTER COLUMN data SET STORAGE EXTERNAL;
`;

// Songs admins add; each may sit under a word card as its category (migration 017).
// Packages (migration 019).
const PACKAGES_SQL = `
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
`;

// Products sold by the kilogram (migration 018). Quantities become numeric only once.
const SOLD_BY_KG_SQL = `
ALTER TABLE products ADD COLUMN IF NOT EXISTS sale_unit text NOT NULL DEFAULT 'piece';
ALTER TABLE products ADD COLUMN IF NOT EXISTS unit_step numeric(6, 3) NOT NULL DEFAULT 1;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_sale_unit_check;
ALTER TABLE products ADD CONSTRAINT products_sale_unit_check CHECK (
  (sale_unit = 'piece' AND unit_step = 1) OR (sale_unit = 'kg' AND unit_step IN (0.25, 0.5, 1)));
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS sale_unit text NOT NULL DEFAULT 'piece';
ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_sale_unit_check;
ALTER TABLE order_items ADD CONSTRAINT order_items_sale_unit_check CHECK (sale_unit IN ('piece', 'kg'));
DO $kg$ BEGIN
  IF (SELECT data_type FROM information_schema.columns WHERE table_name = 'products' AND column_name = 'stock_quantity') = 'integer' THEN
    ALTER TABLE products ALTER COLUMN stock_quantity TYPE numeric(12, 3);
  END IF;
  IF (SELECT data_type FROM information_schema.columns WHERE table_name = 'order_items' AND column_name = 'quantity') = 'integer' THEN
    ALTER TABLE order_items ALTER COLUMN quantity TYPE numeric(12, 3);
  END IF;
END $kg$;
`;

const MUSIC_CARDS_SQL = `CREATE TABLE IF NOT EXISTS music_cards (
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
  audio_seconds real,
  original_seconds real,
  clip_start_seconds real,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

// A gift carries a recorded video or voice message, a song, or both.
const GIFT_CONTENT_CHECK = `(media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND media_data_base64 IS NOT NULL AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_size_bytes IS NULL AND music_card_id IS NOT NULL)`;

const SERVICES_SQL = `-- Service owners (spa, hair, photography…): accounts the admin creates, with their service type.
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
`;

const SERVICE_RATINGS_SALES_SQL = `-- The person who had the service rates it, with the link in the SMS sent when it is done.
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
`;

const SERVICE_APPROVAL_SQL = `-- Mesbo checks every service before customers see it, and adds its own amount to the
-- owner's price. Services that were already on sale count as approved, with nothing added.
ALTER TABLE services ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (admin_fee >= 0);
ALTER TABLE services ADD COLUMN IF NOT EXISTS approved_at timestamptz DEFAULT now();
ALTER TABLE services ALTER COLUMN approved_at DROP DEFAULT;
-- Why it wasn't approved; the owner sees it. Empty while waiting or approved.
ALTER TABLE services ADD COLUMN IF NOT EXISTS review_note text;
-- What a booking pays the owner, and what Mesbo added (empty for older bookings: all the owner's).
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS owner_price numeric(12, 2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2);
`;

// Raise this with every schema change, so a dev server that is already running applies it too.
const SCHEMA_VERSION = 31;

const globalForPool = globalThis as typeof globalThis & {
  mesboPool?: Pool;
  mesboSchemaReady?: Promise<void>;
  mesboSchemaVersion?: number;
};

export function getDb(): Pool {
  if (globalForPool.mesboPool) return globalForPool.mesboPool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be configured for server-side data access.");
  }
  const ssl = process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined;
  // One shared pool per server process. Creating a pool per request (the old
  // production behaviour) quickly exhausts the database's connection limit.
  const pool = new Pool({ connectionString, ssl, max: 10 });
  globalForPool.mesboPool = pool;
  return pool;
}

/**
 * Applies small, idempotent schema upgrades the current code depends on, once per
 * server process. Mirrors database/migrations/006 to 010
 * so an installation that skipped that file keeps working. Safe to run repeatedly.
 */
export function ensureSchema(): Promise<void> {
  if (!globalForPool.mesboSchemaReady || globalForPool.mesboSchemaVersion !== SCHEMA_VERSION) {
    globalForPool.mesboSchemaVersion = SCHEMA_VERSION;
    globalForPool.mesboSchemaReady = (async () => {
      const client = await getDb().connect();
      try {
        // Service owners' accounts (migration 026). A new role can't be used in the transaction that adds it.
        await client.query("ALTER TYPE account_role ADD VALUE IF NOT EXISTS 'service_owner'");
        await client.query("BEGIN");
        await client.query("ALTER TABLE gifts ADD COLUMN IF NOT EXISTS opened_at timestamptz");
        await client.query(
          "ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check",
        );
        await client.query(
          `ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
             CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                                   'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed'))`,
        );
        await client.query(
          `CREATE TABLE IF NOT EXISTS gift_access_attempts (
             id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
             gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
             phone_e164 text,
             succeeded boolean NOT NULL DEFAULT false,
             attempted_at timestamptz NOT NULL DEFAULT now()
           )`,
        );
        await client.query(
          "CREATE INDEX IF NOT EXISTS gift_access_attempts_recent_idx ON gift_access_attempts(gift_id, attempted_at DESC)",
        );
        await client.query(
          `CREATE TABLE IF NOT EXISTS gift_replies (
             id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
             gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
             note text NOT NULL DEFAULT '',
             media_type gift_media_type NOT NULL,
             media_content_type text NOT NULL,
             media_file_name text NOT NULL,
             media_data_base64 text NOT NULL,
             media_size_bytes bigint NOT NULL CHECK (media_size_bytes > 0),
             seen_at timestamptz,
             created_at timestamptz NOT NULL DEFAULT now()
           )`,
        );
        await client.query(
          "CREATE INDEX IF NOT EXISTS gift_replies_gift_created_idx ON gift_replies(gift_id, created_at)",
        );
        await client.query("ALTER TABLE gifts ADD COLUMN IF NOT EXISTS message_code text");
        await client.query("ALTER TABLE gifts ADD COLUMN IF NOT EXISTS recipient_notified_at timestamptz");
        await client.query(
          `UPDATE gifts
              SET message_code = translate(upper(substr(md5(id::text || random()::text), 1, 8)), '01', 'GH')
            WHERE message_code IS NULL`,
        );
        await client.query("CREATE UNIQUE INDEX IF NOT EXISTS gifts_message_code_key ON gifts(message_code)");
        await client.query(`ALTER TABLE orders ALTER COLUMN currency SET DEFAULT 'ETB'`);
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount_due numeric(12, 2)`);
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS exchange_rate numeric(12, 4)`);
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS exchange_rate_date date`);
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_country char(2)`);
        // unpaid: placed without online payment (Chapa not configured)
        // pending: waiting for the Chapa payment; paid; cancelled: payment never completed
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid'`);
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at timestamptz`);
        await client.query(`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check`);
        await client.query(`ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'cancelled'))`);
        await client.query(`UPDATE orders SET currency = 'ETB', amount_due = subtotal WHERE amount_due IS NULL`);
        await client.query(`ALTER TABLE gifts ADD COLUMN IF NOT EXISTS notify_recipient boolean NOT NULL DEFAULT true`);
        // Optional delivery map pin (database/migrations/011-delivery-map-pin.sql).
        await client.query(`ALTER TABLE order_deliveries ADD COLUMN IF NOT EXISTS latitude double precision`);
        await client.query(`ALTER TABLE order_deliveries ADD COLUMN IF NOT EXISTS longitude double precision`);
        await client.query(`ALTER TABLE order_deliveries DROP CONSTRAINT IF EXISTS order_deliveries_map_pin_check`);
        await client.query(`ALTER TABLE order_deliveries ADD CONSTRAINT order_deliveries_map_pin_check CHECK (
  (latitude IS NULL AND longitude IS NULL)
  OR (latitude IS NOT NULL AND longitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
)`);
        // When the recipient confirmed (or corrected) the delivery spot (migration 012).
        await client.query(`ALTER TABLE order_deliveries ADD COLUMN IF NOT EXISTS location_confirmed_at timestamptz`);
        // Delivery person accepts the order; codes texted to open a gift (migration 014).
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_accepted_at timestamptz`);
        await client.query(`CREATE TABLE IF NOT EXISTS gift_open_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
)`);
        await client.query(`CREATE INDEX IF NOT EXISTS gift_open_codes_gift_created_idx ON gift_open_codes(gift_id, created_at DESC)`);
        // Thank-you replies may be text only (database/migrations/013-gift-code-and-text-thanks.sql).
        for (const column of ["media_type", "media_content_type", "media_file_name", "media_data_base64", "media_size_bytes"]) {
          await client.query(`ALTER TABLE gift_replies ALTER COLUMN ${column} DROP NOT NULL`);
        }
        await client.query(`ALTER TABLE gift_replies DROP CONSTRAINT IF EXISTS gift_replies_content_check`);
        await client.query(`ALTER TABLE gift_replies ADD CONSTRAINT gift_replies_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND media_data_base64 IS NOT NULL AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_size_bytes IS NULL AND btrim(note) <> '')
)`);
        await client.query(`CREATE TABLE IF NOT EXISTS payment_attempts (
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
)`);
        await client.query(`CREATE INDEX IF NOT EXISTS payment_attempts_order_idx ON payment_attempts(order_id, created_at DESC)`);
        await client.query(`CREATE TABLE IF NOT EXISTS exchange_rates (
  rate_date date NOT NULL,
  currency char(3) NOT NULL,
  buying numeric(14, 4) NOT NULL,
  selling numeric(14, 4) NOT NULL,
  weighted_average numeric(14, 4) NOT NULL,
  source text NOT NULL DEFAULT 'NBE',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (rate_date, currency)
)`);
        // Live delivery tracking (migration 016): when the driver was assigned, came
        // near (about 1 km) and arrived (about 150 m), and each driver's last position.
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_assigned_at timestamptz`);
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_nearby_at timestamptz`);
        await client.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_arrived_at timestamptz`);
        await client.query(`CREATE TABLE IF NOT EXISTS delivery_positions (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision,
  updated_at timestamptz NOT NULL DEFAULT now()
)`);
        // Word cards admins edit (migration 015). The first cards are added only when
        // the table is created, so cards an admin deleted don't come back.
        const hadWordCards = await client.query<{ present: boolean }>(
          "SELECT to_regclass('public.word_cards') IS NOT NULL AS present",
        );
        await client.query(`CREATE TABLE IF NOT EXISTS word_cards (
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
)`);
        await client.query(`CREATE INDEX IF NOT EXISTS word_cards_order_idx ON word_cards(sort_order, created_at)`);
        if (!hadWordCards.rows[0]?.present) {
          for (const [position, card] of DEFAULT_WORD_CARDS.entries()) {
            await client.query(
              `INSERT INTO word_cards (symbol, word, sound, meaning_en, meaning_am, occasion_en, occasion_am, note, gloss, colour, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
              [card.symbol, card.word, card.sound, card.meaningEn, card.meaningAm, card.occasionEn, card.occasionAm,
                card.note, card.gloss, card.colour, (position + 1) * 10],
            );
          }
        }
        // Music cards and songs sent with gifts (migration 017).
        await client.query(MUSIC_CARDS_SQL);
        await client.query(`CREATE INDEX IF NOT EXISTS music_cards_order_idx ON music_cards(sort_order, created_at)`);
        await client.query("ALTER TABLE music_cards ADD COLUMN IF NOT EXISTS audio_seconds real");
        await client.query("ALTER TABLE music_cards ADD COLUMN IF NOT EXISTS original_seconds real");
        await client.query("ALTER TABLE music_cards ADD COLUMN IF NOT EXISTS clip_start_seconds real");
        await client.query(`ALTER TABLE gifts ADD COLUMN IF NOT EXISTS music_card_id uuid REFERENCES music_cards(id) ON DELETE RESTRICT`);
        for (const column of ["media_type", "media_content_type", "media_file_name", "media_storage_key", "media_data_base64", "media_size_bytes"]) {
          await client.query(`ALTER TABLE gifts ALTER COLUMN ${column} DROP NOT NULL`);
        }
        await client.query(`ALTER TABLE gifts DROP CONSTRAINT IF EXISTS gifts_content_check`);
        await client.query(`ALTER TABLE gifts ADD CONSTRAINT gifts_content_check CHECK (${GIFT_CONTENT_CHECK})`);
      // Products sold by weight (tef, shiro, berbere): price per kg, stock and order quantities in kg.
      await client.query(SOLD_BY_KG_SQL);
      // Admin packages and customers' own packages (migration 019).
      await client.query(PACKAGES_SQL);
      // Shipping prices and the fee each order paid (migration 020).
      await client.query(SHIPPING_SQL);
      await client.query(PRODUCT_MEDIA_SQL);
      await client.query(HOLIDAY_SALE_SQL);
      await client.query(GIFT_FIT_SQL);
      // Service owners, their services and the bookings (migration 026).
      await client.query(SERVICES_SQL);
      // Ratings of services, and their owners' sales (migration 027).
      await client.query(SERVICE_RATINGS_SALES_SQL);
      // Approval of services and Mesbo's amount on top (migration 028).
      await client.query(SERVICE_APPROVAL_SQL);
      // The GIF made from a product's photos (migration 022).
      await client.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS animation text;");
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        // Let the next request try again rather than caching the failure.
        globalForPool.mesboSchemaReady = undefined;
        // Usually a permissions problem: run the migration file manually instead.
        console.error(
          "[mesbo] Automatic schema upgrade failed; run the SQL files in database/migrations/.",
          error instanceof Error ? error.message : error,
        );
      } finally {
        client.release();
      }
    })();
  }
  return globalForPool.mesboSchemaReady;
}
