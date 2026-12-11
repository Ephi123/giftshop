-- 022: the GIF made from a product's photos (main, side, back, close-up), offered to
-- customers on the product page. Holds a product_media path.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

ALTER TABLE products ADD COLUMN IF NOT EXISTS animation text;
