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
