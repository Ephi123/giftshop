-- 032: notifications for every change. Owners hear what the admin changed (account on or off,
-- details, hidden products and services, password reset, charges, hidden ratings, sold out);
-- users hear about suspension and their admin or delivery access; admins hear about policy
-- agreements, doubted IDs, poor ratings and sell-outs. The app applies this itself on start-up.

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
                        'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access'));
