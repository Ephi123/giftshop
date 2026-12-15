-- Notifications also sent by the Telegram bot (migration 037).
-- Notifications from before this get telegram_at = now(), so the old ones are not sent.
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS telegram_at timestamptz DEFAULT now();
ALTER TABLE user_notifications ALTER COLUMN telegram_at DROP DEFAULT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS telegram_result text;
CREATE INDEX IF NOT EXISTS user_notifications_telegram_waiting_idx
  ON user_notifications(created_at) WHERE telegram_at IS NULL;
-- Off after /stop in the bot or in the profile.
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS telegram_notifications boolean NOT NULL DEFAULT true;
