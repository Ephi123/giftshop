-- Message code + recipient SMS: each gift gets a short code the recipient can
-- type on /scan, and we record when the recipient was texted that a gift is coming.
BEGIN;

ALTER TABLE gifts ADD COLUMN IF NOT EXISTS message_code text;
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS recipient_notified_at timestamptz;

-- Existing gifts: 8 characters from an MD5 hash (0 and 1 swapped for G and H).
UPDATE gifts
   SET message_code = translate(upper(substr(md5(id::text || random()::text), 1, 8)), '01', 'GH')
 WHERE message_code IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS gifts_message_code_key ON gifts(message_code);

COMMIT;
