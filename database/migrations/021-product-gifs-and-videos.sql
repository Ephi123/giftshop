-- 021: GIFs and short videos as product pictures. product_images.image_url holds the
-- file's path, like any other picture address.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

CREATE TABLE IF NOT EXISTS product_media (
  -- The address the shop uses: /api/product-media/<uuid>.<gif|mp4|webm>
  path text PRIMARY KEY,
  content_type text NOT NULL CHECK (content_type IN ('image/gif', 'video/mp4', 'video/webm')),
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Already-compressed files: kept as they are, so pieces of a video can be read quickly.
ALTER TABLE product_media ALTER COLUMN data SET STORAGE EXTERNAL;
