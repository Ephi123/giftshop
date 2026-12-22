-- Messages from Mesob (migration 050): a super admin writes to everyone, or to customers, the team,
-- delivery people, shop owners, service owners or dealers. Each person gets it as a notification
-- (in the bell, and by email or Telegram when they turned those on); the message is kept here.
CREATE TABLE IF NOT EXISTS admin_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sent_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  audiences text[] NOT NULL CHECK (cardinality(audiences) > 0),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  message_am text CHECK (message_am IS NULL OR char_length(message_am) BETWEEN 1 AND 1000),
  recipients integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_broadcasts_created_idx ON admin_broadcasts (created_at DESC);
ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied', 'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale', 'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed', 'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided', 'documents_submitted', 'documents_reviewed', 'shop_rated', 'owner_reported', 'report_decided', 'owner_warned', 'shop_documents_submitted', 'service_documents_submitted', 'shop_withdrawal_requested', 'service_withdrawal_requested', 'shop_policy_agreed', 'service_policy_agreed', 'shop_id_flagged', 'service_id_flagged', 'shop_rating_low', 'service_rating_low', 'shop_sold_out', 'product_sold_out', 'account_status', 'owner_updated', 'product_hidden', 'service_hidden', 'password_reset', 'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access', 'shop_page_cleared', 'service_page_cleared', 'package_submitted', 'package_reviewed', 'owner_sale_saved', 'support_message', 'support_reply', 'dealer_applied', 'dealer_decided', 'dealer_sale', 'dealer_withdrawal_requested', 'mesob_message'));
