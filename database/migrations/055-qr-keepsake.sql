-- The epoxy QR keepsake (migration 055): when a buyer adds a message to a gift, Mesob sets its QR code
-- in epoxy for the recipient. Its charge depends on the order's price: the admin sets up to 4 steps,
-- each "up to this total, this charge", the last one for anything above.
CREATE TABLE IF NOT EXISTS keepsake_charges (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  tiers jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO keepsake_charges (id, tiers)
VALUES (true, '[{"upTo":1000,"fee":150},{"upTo":3000,"fee":250},{"upTo":7000,"fee":350},{"upTo":null,"fee":500}]')
ON CONFLICT (id) DO NOTHING;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS keepsake_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (keepsake_fee >= 0);
