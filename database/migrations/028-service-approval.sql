-- 028: the admin approves services before they are shown, and adds Mesbo's amount to the owner's price.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed'));

-- Mesbo checks every service before customers see it, and adds its own amount to the
-- owner's price. Services that were already on sale count as approved, with nothing added.
ALTER TABLE services ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (admin_fee >= 0);
ALTER TABLE services ADD COLUMN IF NOT EXISTS approved_at timestamptz DEFAULT now();
ALTER TABLE services ALTER COLUMN approved_at DROP DEFAULT;
-- Why it wasn't approved; the owner sees it. Empty while waiting or approved.
ALTER TABLE services ADD COLUMN IF NOT EXISTS review_note text;
-- What a booking pays the owner, and what Mesbo added (empty for older bookings: all the owner's).
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS owner_price numeric(12, 2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2);
