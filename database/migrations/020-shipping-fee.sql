-- 020: shipping fee. Admins set an initial price and a price per kilometre (birr) and
-- where the shop is; each order keeps the fee and distance it was charged.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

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
