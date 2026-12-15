-- 034: files in Cloudflare R2. Gift recordings, thank-you replies, owners' papers, withdrawal
-- receipts, songs and product GIFs/videos can keep a key in R2 instead of the file itself; photos
-- become public R2 addresses. The app applies this itself on start-up; move existing files
-- with: node scripts/move-media-to-r2.mjs

ALTER TABLE gift_replies ADD COLUMN IF NOT EXISTS media_storage_key text;
ALTER TABLE owner_documents ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE owner_documents ALTER COLUMN data_base64 DROP NOT NULL;
ALTER TABLE owner_documents DROP CONSTRAINT IF EXISTS owner_documents_file_check;
ALTER TABLE owner_documents ADD CONSTRAINT owner_documents_file_check CHECK (data_base64 IS NOT NULL OR storage_key IS NOT NULL);
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS receipt_storage_key text;
ALTER TABLE music_cards ADD COLUMN IF NOT EXISTS audio_storage_key text;
ALTER TABLE music_cards ALTER COLUMN audio_data DROP NOT NULL;
ALTER TABLE music_cards DROP CONSTRAINT IF EXISTS music_cards_audio_check;
ALTER TABLE music_cards ADD CONSTRAINT music_cards_audio_check CHECK (audio_data IS NOT NULL OR audio_storage_key IS NOT NULL);
ALTER TABLE product_media ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE product_media ALTER COLUMN data DROP NOT NULL;
ALTER TABLE product_media DROP CONSTRAINT IF EXISTS product_media_file_check;
ALTER TABLE product_media ADD CONSTRAINT product_media_file_check CHECK (data IS NOT NULL OR storage_key IS NOT NULL);

ALTER TABLE gifts DROP CONSTRAINT IF EXISTS gifts_content_check;
ALTER TABLE gifts ADD CONSTRAINT gifts_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND (media_data_base64 IS NOT NULL OR media_storage_key IS NOT NULL) AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_storage_key IS NULL AND media_size_bytes IS NULL AND music_card_id IS NOT NULL));
ALTER TABLE gift_replies DROP CONSTRAINT IF EXISTS gift_replies_content_check;
ALTER TABLE gift_replies ADD CONSTRAINT gift_replies_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND (media_data_base64 IS NOT NULL OR media_storage_key IS NOT NULL) AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_storage_key IS NULL AND media_size_bytes IS NULL AND btrim(note) <> ''));
