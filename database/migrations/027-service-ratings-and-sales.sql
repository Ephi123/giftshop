-- 027: ratings of services by the people who had them, and service owners' own sales.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated'));

-- The person who had the service rates it, with the link in the SMS sent when it is done.
-- The owner never sees that link: they know the service code, so it can't be enough to rate.
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS rating_token text;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS stars integer CHECK (stars BETWEEN 1 AND 5);
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS review text;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS rated_at timestamptz;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS review_hidden boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS service_bookings_rated_idx ON service_bookings(service_id, rated_at DESC) WHERE stars IS NOT NULL;
-- A service owner's own sale: a percent off all or some of their services between two days.
CREATE TABLE IF NOT EXISTS service_sales (
  owner_id uuid PRIMARY KEY REFERENCES service_owner_profiles(user_id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  name_am text NOT NULL DEFAULT '',
  percent integer NOT NULL CHECK (percent BETWEEN 1 AND 90),
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  enabled boolean NOT NULL DEFAULT true,
  -- Empty: all their services, also ones added later.
  service_ids uuid[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
