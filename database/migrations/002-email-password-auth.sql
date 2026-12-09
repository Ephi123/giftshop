-- Add email/password login to an existing Mesbo database.
ALTER TYPE auth_provider ADD VALUE IF NOT EXISTS 'email_password';

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

ALTER TABLE auth_identities
  ADD COLUMN IF NOT EXISTS password_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS customer_profiles_email_unique_idx
  ON customer_profiles(lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS email_login_attempts (
  email text PRIMARY KEY,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
