-- The gift recipient confirms (or corrects) the delivery location from the
-- link in their SMS, and the sender, admin and driver are told.
BEGIN;

ALTER TABLE order_deliveries ADD COLUMN IF NOT EXISTS location_confirmed_at timestamptz;

ALTER TABLE user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications
  ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed'));

COMMIT;
