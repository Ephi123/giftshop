-- Migration 042: Payo for customers in Ethiopia, Chapa as an option with its fee.
-- How a customer pays: Payo (telebirr or a bank transfer, in Ethiopia) or Chapa. Paying by Chapa
-- in Ethiopia adds Chapa's transaction fee, which the admin sets (Admin → Charges & shipping).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method text CHECK (payment_method IN ('payo', 'chapa'));
-- Birr added for the payment (Chapa's fee); part of what the customer pays, not of the shop's sales.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (payment_fee >= 0);
UPDATE orders SET payment_method = 'chapa'
 WHERE payment_method IS NULL AND EXISTS (SELECT 1 FROM payment_attempts WHERE payment_attempts.order_id = orders.id);
-- Payo's own id for the order (its webhook names it).
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS provider_order_id text;
CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_provider_order_idx
  ON payment_attempts(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS payment_settings (
  -- One row only.
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  chapa_local_fee_percent numeric(5, 2) NOT NULL DEFAULT 3.5 CHECK (chapa_local_fee_percent BETWEEN 0 AND 10),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO payment_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
