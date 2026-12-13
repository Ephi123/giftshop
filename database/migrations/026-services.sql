-- 026: services sold by service owners, booked together with a flower or other products.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

ALTER TYPE account_role ADD VALUE IF NOT EXISTS 'service_owner';

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done'));

-- Service owners (spa, hair, photography…): accounts the admin creates, with their service type.
CREATE TABLE IF NOT EXISTS service_owner_profiles (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  business_name text NOT NULL CHECK (btrim(business_name) <> ''),
  service_type text NOT NULL CHECK (btrim(service_type) <> ''),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- What they offer. With included_service_ids it is a package of their own services.
CREATE TABLE IF NOT EXISTS services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES service_owner_profiles(user_id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  description text NOT NULL DEFAULT '',
  price numeric(12, 2) NOT NULL CHECK (price > 0),
  images text[] NOT NULL,
  included_service_ids uuid[] NOT NULL DEFAULT '{}',
  address_line_1 text NOT NULL,
  city text NOT NULL,
  region text NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  -- 0 = Sunday … 6 = Saturday; times are Ethiopian local time, "09:00".
  open_days integer[] NOT NULL,
  open_from text NOT NULL,
  open_to text NOT NULL,
  duration_minutes integer,
  is_active boolean NOT NULL DEFAULT true,
  hidden_by_admin boolean NOT NULL DEFAULT false,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS services_owner_idx ON services(owner_id, created_at DESC);
-- A booked service: one per order, with a copy of what was booked. The order's delivery
-- address is the service's place, where the flower or other products are brought.
CREATE TABLE IF NOT EXISTS service_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  owner_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  service_name text NOT NULL,
  business_name text NOT NULL,
  business_phone text NOT NULL,
  service_type text NOT NULL,
  includes text[] NOT NULL DEFAULT '{}',
  price numeric(12, 2) NOT NULL,
  starts_at timestamptz NOT NULL,
  for_self boolean NOT NULL DEFAULT false,
  -- Texted to the recipient, who shows it at the service.
  service_code text NOT NULL UNIQUE,
  text_recipient boolean NOT NULL DEFAULT true,
  announced_at timestamptz,
  recipient_texted_at timestamptz,
  status text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'done')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_bookings_owner_idx ON service_bookings(owner_id, starts_at);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS is_service boolean NOT NULL DEFAULT false;
