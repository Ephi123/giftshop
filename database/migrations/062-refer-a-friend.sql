-- Refer a friend (migration 062). Each customer can share their own invite code (a Mesob promo
-- code with referrer_id): a friend's first order gets friend_percent off. Once that order is paid
-- (or delivered, when paid on delivery), the inviter gets a one-time reward code only they can use
-- (for_user_id), reward_percent off, for reward_days. Set in Admin → Charges & shipping.
CREATE TABLE IF NOT EXISTS referral_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  active boolean NOT NULL DEFAULT true,
  friend_percent integer NOT NULL DEFAULT 10 CHECK (friend_percent BETWEEN 1 AND 50),
  reward_percent integer NOT NULL DEFAULT 10 CHECK (reward_percent BETWEEN 1 AND 50),
  reward_days integer NOT NULL DEFAULT 90 CHECK (reward_days BETWEEN 7 AND 365),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO referral_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS referrer_id uuid REFERENCES app_users(id) ON DELETE CASCADE;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS for_user_id uuid REFERENCES app_users(id) ON DELETE CASCADE;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS reward_for_order uuid UNIQUE REFERENCES orders(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS promo_codes_one_invite_per_user ON promo_codes(referrer_id) WHERE referrer_id IS NOT NULL;
