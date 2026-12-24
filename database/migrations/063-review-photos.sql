-- Product reviews with photos (migration 063): buyers rate Mesob's own products too (no owner),
-- and add up to 3 photos to a rating. Admin → Reviews can hide any of them.
ALTER TABLE shop_ratings ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE shop_ratings ADD COLUMN IF NOT EXISTS photos text[] NOT NULL DEFAULT '{}';
