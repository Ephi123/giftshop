-- Track when a recipient first opens a gift message, and add notification types
-- for new orders (to admins) and opened gift messages (to the sender and admins).
BEGIN;

ALTER TABLE gifts
  ADD COLUMN IF NOT EXISTS opened_at timestamptz;

ALTER TABLE user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;

ALTER TABLE user_notifications
  ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened'));

COMMIT;
