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
