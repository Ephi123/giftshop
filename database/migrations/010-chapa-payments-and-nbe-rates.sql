-- Online payment with Chapa, in ETB (buyers in Ethiopia) or USD (buyers
-- abroad, converted at the National Bank of Ethiopia rate).
BEGIN;

-- Product prices and orders.subtotal are in birr. orders.currency is now the
-- currency the buyer pays in, and amount_due is what they pay.
ALTER TABLE orders ALTER COLUMN currency SET DEFAULT 'ETB';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount_due numeric(12, 2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS exchange_rate numeric(12, 4);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS exchange_rate_date date;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_country char(2);
-- unpaid: placed without online payment (Chapa not configured)
-- pending: waiting for the Chapa payment; paid; cancelled: payment never completed
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'cancelled'));
-- Existing orders were priced in birr.
UPDATE orders SET currency = 'ETB', amount_due = subtotal WHERE amount_due IS NULL;

-- Whether the gift recipient should be texted (sent once the order is paid).
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS notify_recipient boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'chapa',
  tx_ref text NOT NULL UNIQUE,
  currency char(3) NOT NULL CHECK (currency IN ('ETB', 'USD')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  exchange_rate numeric(12, 4),
  exchange_rate_date date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  provider_reference text,
  checkout_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz
);
CREATE INDEX IF NOT EXISTS payment_attempts_order_idx ON payment_attempts(order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS exchange_rates (
  rate_date date NOT NULL,
  currency char(3) NOT NULL,
  buying numeric(14, 4) NOT NULL,
  selling numeric(14, 4) NOT NULL,
  weighted_average numeric(14, 4) NOT NULL,
  source text NOT NULL DEFAULT 'NBE',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (rate_date, currency)
);

COMMIT;
