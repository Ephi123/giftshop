-- 023: holiday sale: a percent off chosen categories between two dates, set in Admin → Holiday sale.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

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
