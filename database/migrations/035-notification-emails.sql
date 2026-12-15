-- Every notification is also emailed to its person (migration 035).
-- Notifications from before this get emailed_at = now(), so the old ones are not sent.
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS emailed_at timestamptz DEFAULT now();
ALTER TABLE user_notifications ALTER COLUMN emailed_at DROP DEFAULT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS email_result text;
CREATE INDEX IF NOT EXISTS user_notifications_email_waiting_idx
  ON user_notifications(created_at) WHERE emailed_at IS NULL;
-- Off once the person uses "Stop these emails" or turns it off in their profile.
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS notification_emails boolean NOT NULL DEFAULT true;
