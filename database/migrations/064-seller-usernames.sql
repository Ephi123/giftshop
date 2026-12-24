-- Shop and service usernames (migration 064), like on Instagram: mesob…/@abebe.crafts.
-- One list for shops and services together. Existing owners get one from their business name;
-- new owners get one when their profile is made; they can change it in My page.
CREATE TABLE IF NOT EXISTS seller_usernames (
  username text PRIMARY KEY CHECK (username ~ '^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$' AND username !~ '\.\.'),
  kind text NOT NULL CHECK (kind IN ('shop', 'service')),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL DEFAULT now(),
  -- The owner picked it (not the one Mesob made from the business name): changes wait 14 days.
  chosen boolean NOT NULL DEFAULT false,
  UNIQUE (kind, user_id)
);
-- A first version of this table had no "chosen" column.
ALTER TABLE seller_usernames ADD COLUMN IF NOT EXISTS chosen boolean NOT NULL DEFAULT false;

-- A free username made from the business name (only its English letters and numbers);
-- names in Amharic get "shop" or "service" and a few characters of the account.
CREATE OR REPLACE FUNCTION mesob_new_username(p_kind text, p_user uuid, p_name text) RETURNS text AS $fn$
DECLARE
  base text := left(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '', 'g'), 24);
  candidate text;
  n integer := 1;
BEGIN
  SELECT username INTO candidate FROM seller_usernames WHERE kind = p_kind AND user_id = p_user;
  IF candidate IS NOT NULL THEN RETURN candidate; END IF;
  IF length(base) < 3 OR base ~ '^[0-9]+$' OR base LIKE '%mesob%' OR base IN ('admin', 'shop', 'shops', 'service', 'services', 'support', 'help', 'official') THEN
    base := p_kind || '.' || left(replace(p_user::text, '-', ''), 6);
  END IF;
  LOOP
    candidate := CASE WHEN n = 1 THEN base ELSE base || n::text END;
    INSERT INTO seller_usernames (username, kind, user_id) VALUES (candidate, p_kind, p_user) ON CONFLICT DO NOTHING;
    IF FOUND THEN RETURN candidate; END IF;
    -- Taken by someone else, or this owner got one at the same moment.
    SELECT username INTO candidate FROM seller_usernames WHERE kind = p_kind AND user_id = p_user;
    IF candidate IS NOT NULL THEN RETURN candidate; END IF;
    n := n + 1;
  END LOOP;
END
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION mesob_username_for_shop() RETURNS trigger AS $fn$
BEGIN PERFORM mesob_new_username('shop', NEW.user_id, NEW.business_name); RETURN NEW; END
$fn$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION mesob_username_for_service() RETURNS trigger AS $fn$
BEGIN PERFORM mesob_new_username('service', NEW.user_id, NEW.business_name); RETURN NEW; END
$fn$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS shop_owner_username ON shop_owner_profiles;
CREATE TRIGGER shop_owner_username AFTER INSERT ON shop_owner_profiles FOR EACH ROW EXECUTE FUNCTION mesob_username_for_shop();
DROP TRIGGER IF EXISTS service_owner_username ON service_owner_profiles;
CREATE TRIGGER service_owner_username AFTER INSERT ON service_owner_profiles FOR EACH ROW EXECUTE FUNCTION mesob_username_for_service();

SELECT mesob_new_username('shop', user_id, business_name) FROM shop_owner_profiles ORDER BY created_at;
SELECT mesob_new_username('service', user_id, business_name) FROM service_owner_profiles ORDER BY created_at;
