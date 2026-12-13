-- Live delivery tracking. The app also applies this itself on start-up.
-- When a delivery person was assigned, came within about 1 km ("nearly there") and
-- arrived (about 150 m) at the pinned spot.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_assigned_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_nearby_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_arrived_at timestamptz;

-- Each delivery person's last known position, sent by the delivery screen while
-- they have a delivery on the way.
CREATE TABLE IF NOT EXISTS delivery_positions (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived'));
