-- 024: telling customers about a holiday sale, by notification and by email.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

-- A sale notification belongs to no order, and has its own Amharic text.
ALTER TABLE user_notifications ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS message_am text;
ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale'));
-- Off once the customer uses the "stop sale emails" link.
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS sale_emails boolean NOT NULL DEFAULT true;
-- When customers were told about the sale; empty again when its name, percent or dates change.
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS notified_at timestamptz;
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
ALTER TABLE holiday_sale ADD COLUMN IF NOT EXISTS email_error text;
-- Who the current sale is emailed to, and how far that got.
CREATE TABLE IF NOT EXISTS sale_email_queue (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  claimed_at timestamptz,
  sent_at timestamptz,
  failed_at timestamptz
);
