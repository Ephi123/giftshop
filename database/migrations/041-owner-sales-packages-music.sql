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
                        'package_submitted', 'package_reviewed', 'owner_sale_saved'));
