-- 028: the admin approves services before they are shown; Mesbo adds one amount to every owner's price.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed'));

-- Mesbo checks every service before customers see it, and adds one amount, the same for
-- every service, to the owner's price. Services that were already on sale count as approved.
CREATE TABLE IF NOT EXISTS service_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  admin_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (admin_fee >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO service_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
-- Not used: Mesbo's amount is service_settings.admin_fee for every service.
ALTER TABLE services ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (admin_fee >= 0);
ALTER TABLE services ADD COLUMN IF NOT EXISTS approved_at timestamptz DEFAULT now();
ALTER TABLE services ALTER COLUMN approved_at DROP DEFAULT;
-- Why it wasn't approved; the owner sees it. Empty while waiting or approved.
ALTER TABLE services ADD COLUMN IF NOT EXISTS review_note text;
-- Approved at least once, so a change made after that shows as "changed" to the admin.
ALTER TABLE services ADD COLUMN IF NOT EXISTS was_approved boolean NOT NULL DEFAULT false;
UPDATE services SET was_approved = true WHERE approved_at IS NOT NULL AND NOT was_approved;
-- What a booking pays the owner, and what Mesbo added (empty for older bookings: all the owner's).
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS owner_price numeric(12, 2);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS admin_fee numeric(12, 2);
