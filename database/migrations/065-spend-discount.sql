-- The spend discount (migration 065): spend at least an amount in one order and Mesob takes a
-- percent off. The admin sets up to 4 steps; it starts off. Each order keeps what it took off.
CREATE TABLE IF NOT EXISTS spend_discounts (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  active boolean NOT NULL DEFAULT false,
  steps jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO spend_discounts (id, active, steps)
VALUES (true, false, '[{"from":2000,"percent":5},{"from":5000,"percent":10}]')
ON CONFLICT (id) DO NOTHING;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS spend_percent numeric(5, 2) CHECK (spend_percent > 0 AND spend_percent <= 90);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS spend_discount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (spend_discount >= 0);
