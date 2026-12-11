-- Optional map pin the customer drops for the recipient's delivery spot.
BEGIN;

ALTER TABLE order_deliveries ADD COLUMN IF NOT EXISTS latitude double precision;
ALTER TABLE order_deliveries ADD COLUMN IF NOT EXISTS longitude double precision;
ALTER TABLE order_deliveries DROP CONSTRAINT IF EXISTS order_deliveries_map_pin_check;
ALTER TABLE order_deliveries ADD CONSTRAINT order_deliveries_map_pin_check CHECK (
  (latitude IS NULL AND longitude IS NULL)
  OR (latitude IS NOT NULL AND longitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);

COMMIT;
