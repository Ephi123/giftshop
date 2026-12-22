-- Messages from Mesob to particular people (migration 052): a super admin can also write to chosen
-- accounts. Their ids are kept with the message, so the history shows who got it.
ALTER TABLE admin_broadcasts ADD COLUMN IF NOT EXISTS people uuid[];
