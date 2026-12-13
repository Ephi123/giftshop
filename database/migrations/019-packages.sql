-- 019: packages. Admin packages (e.g. Asbeza: tef, shiro, berbere; Valentine: roses,
-- candle, chocolate) with a package price, optionally scaled to a customer's budget;
-- and customers' own named packages. An ordered package is one order line whose
-- contents are listed in package_contents.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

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
