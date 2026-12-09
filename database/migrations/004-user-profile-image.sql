BEGIN;

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS profile_image text;

COMMIT;
