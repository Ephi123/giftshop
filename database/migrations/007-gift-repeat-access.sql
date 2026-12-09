-- Lets a recipient replay an already-opened gift message with their phone number
-- and the gift password (no SMS code), and rate-limits those attempts.
BEGIN;

CREATE TABLE IF NOT EXISTS gift_access_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  phone_e164 text,
  succeeded boolean NOT NULL DEFAULT false,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gift_access_attempts_recent_idx
  ON gift_access_attempts(gift_id, attempted_at DESC);

COMMIT;
