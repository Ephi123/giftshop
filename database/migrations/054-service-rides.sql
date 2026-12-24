-- Rides to a booked service (migration 054): the buyer of a service can add a ride that takes the
-- recipient from where they are to the service, and home again if they like. Mesob's own drivers
-- (delivery people with a car of that class) give it. The admin sets each class's fare (one way) and
-- how far from the service a pickup may be; the recipient pins the pickup spot before the booking.
CREATE TABLE IF NOT EXISTS ride_classes (
  class text PRIMARY KEY CHECK (class IN ('economy', 'comfort', 'luxury')),
  fare numeric(12, 2) NOT NULL DEFAULT 0 CHECK (fare >= 0),
  max_km numeric(6, 1) NOT NULL DEFAULT 15 CHECK (max_km > 0 AND max_km <= 200),
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ride_classes (class, fare) VALUES ('economy', 250), ('comfort', 450), ('luxury', 900) ON CONFLICT (class) DO NOTHING;
-- The class of car a delivery person can give rides in (none: parcels only).
ALTER TABLE delivery_profiles ADD COLUMN IF NOT EXISTS vehicle_class text CHECK (vehicle_class IN ('economy', 'comfort', 'luxury'));
ALTER TABLE delivery_profiles ADD COLUMN IF NOT EXISTS vehicle_note text CHECK (vehicle_note IS NULL OR char_length(vehicle_note) <= 80);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ride_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (ride_fee >= 0);
CREATE TABLE IF NOT EXISTS service_rides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  class text NOT NULL CHECK (class IN ('economy', 'comfort', 'luxury')),
  round_trip boolean NOT NULL DEFAULT false,
  fare numeric(12, 2) NOT NULL CHECK (fare >= 0),
  max_km numeric(6, 1) NOT NULL,
  driver_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  pickup_latitude double precision,
  pickup_longitude double precision,
  pickup_address text CHECK (pickup_address IS NULL OR char_length(pickup_address) <= 200),
  pickup_km numeric(6, 1),
  pickup_at timestamptz,
  pickup_confirmed_at timestamptz,
  -- waiting: before pickup; to_service: on the way there; at_service: dropped off (waiting for the ride
  -- home, when there is one); going_home: on the way back; done; cancelled.
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'to_service', 'at_service', 'going_home', 'done', 'cancelled')),
  picked_up_at timestamptz,
  dropped_at timestamptz,
  home_picked_up_at timestamptz,
  done_at timestamptz,
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_rides_driver_idx ON service_rides (driver_id) WHERE status NOT IN ('done', 'cancelled');
