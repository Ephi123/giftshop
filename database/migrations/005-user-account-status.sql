BEGIN;

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active'
  CHECK (account_status IN ('active', 'suspended', 'deleted'));

COMMIT;
