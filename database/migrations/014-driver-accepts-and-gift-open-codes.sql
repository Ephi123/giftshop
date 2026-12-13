-- The delivery person accepts an order (that's when the recipient is texted that
-- the gift is on its way), and the recipient opens the gift with a code we text
-- them when they scan the QR on the parcel.
-- The app applies this itself on start-up (lib/server/db.ts); run it by hand only
-- for a database the app doesn't manage.

BEGIN;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_accepted_at timestamptz;

CREATE TABLE IF NOT EXISTS gift_open_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gift_open_codes_gift_created_idx ON gift_open_codes(gift_id, created_at DESC);

COMMIT;
