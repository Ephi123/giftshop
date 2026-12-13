-- 025: who each product and package suits, for "Help me choose" on the shop. Set in
-- Admin → Products and Admin → Packages.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

-- { sex, ageFrom, ageTo, relations, occasions, interests } as in app/lib/giftFinder.ts; null: not set, suits everyone.
ALTER TABLE products ADD COLUMN IF NOT EXISTS gift_fit jsonb;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS gift_fit jsonb;
