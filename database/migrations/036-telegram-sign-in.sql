-- Sign-up inside the Telegram Mini App (migration 036).
-- Run on its own, not inside a transaction with other changes.
ALTER TYPE auth_provider ADD VALUE IF NOT EXISTS 'telegram';
