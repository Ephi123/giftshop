-- The name on the bank account money is sent to, and the codes that confirm a withdrawal. A code
-- belongs to one withdrawal's amount and account (migration 039).
ALTER TABLE shop_withdrawals ADD COLUMN IF NOT EXISTS account_name text;
CREATE TABLE IF NOT EXISTS withdrawal_codes (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('shop', 'service')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  method text NOT NULL,
  account text NOT NULL,
  account_name text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS withdrawal_codes_owner_idx ON withdrawal_codes(owner_id, created_at DESC);
