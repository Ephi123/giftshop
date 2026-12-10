-- The recipient opens the gift with the gift code from their SMS (no password),
-- and may thank the sender with text only, or with a voice message.
-- The app applies this itself on start-up (lib/server/db.ts); run it by hand only
-- for a database the app doesn't manage.

BEGIN;

ALTER TABLE gift_replies ALTER COLUMN media_type DROP NOT NULL;
ALTER TABLE gift_replies ALTER COLUMN media_content_type DROP NOT NULL;
ALTER TABLE gift_replies ALTER COLUMN media_file_name DROP NOT NULL;
ALTER TABLE gift_replies ALTER COLUMN media_data_base64 DROP NOT NULL;
ALTER TABLE gift_replies ALTER COLUMN media_size_bytes DROP NOT NULL;

ALTER TABLE gift_replies DROP CONSTRAINT IF EXISTS gift_replies_content_check;
ALTER TABLE gift_replies ADD CONSTRAINT gift_replies_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND media_data_base64 IS NOT NULL AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_size_bytes IS NULL AND btrim(note) <> '')
);

COMMIT;
