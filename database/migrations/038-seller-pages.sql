-- Each shop's and service business's own public page: its address, description, picture and
-- background (migration 038).
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_about text NOT NULL DEFAULT '';
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_photo text;
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS page_cover text;
CREATE UNIQUE INDEX IF NOT EXISTS shop_owner_profiles_page_idx ON shop_owner_profiles(page_id);
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_about text NOT NULL DEFAULT '';
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_photo text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS page_cover text;
CREATE UNIQUE INDEX IF NOT EXISTS service_owner_profiles_page_idx ON service_owner_profiles(page_id);
-- Tells an owner that an admin emptied their page.
ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed',
                        'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided',
                        'documents_submitted', 'documents_reviewed', 'shop_rated', 'owner_reported', 'report_decided', 'owner_warned',
                        'shop_documents_submitted', 'service_documents_submitted', 'shop_withdrawal_requested',
                        'service_withdrawal_requested', 'shop_policy_agreed', 'service_policy_agreed', 'shop_id_flagged',
                        'service_id_flagged', 'shop_rating_low', 'service_rating_low', 'shop_sold_out', 'product_sold_out',
                        'account_status', 'owner_updated', 'product_hidden', 'service_hidden', 'password_reset',
                        'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access', 'shop_page_cleared', 'service_page_cleared'));
