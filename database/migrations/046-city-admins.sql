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
