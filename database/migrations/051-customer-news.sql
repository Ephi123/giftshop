-- News for customers (migration 051): a new product in a category they bought from, or a shop's or
-- service's sale, near where they send gifts. Each customer gets at most one news notification in 12
-- hours (bell, and email or Telegram if they turned those on); what waits goes in the next one.
-- Products and sales that exist now count as told already (news_sent_at: the moment they were told).
ALTER TABLE products ADD COLUMN IF NOT EXISTS news_sent_at timestamptz DEFAULT now();
ALTER TABLE products ALTER COLUMN news_sent_at DROP DEFAULT;
ALTER TABLE shop_owner_sales ADD COLUMN IF NOT EXISTS news_sent_at timestamptz DEFAULT now();
ALTER TABLE shop_owner_sales ALTER COLUMN news_sent_at DROP DEFAULT;
ALTER TABLE service_sales ADD COLUMN IF NOT EXISTS news_sent_at timestamptz DEFAULT now();
ALTER TABLE service_sales ALTER COLUMN news_sent_at DROP DEFAULT;
CREATE TABLE IF NOT EXISTS customer_news (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('product', 'shop_sale', 'service_sale')),
  ref uuid NOT NULL,
  line text NOT NULL,
  line_am text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  PRIMARY KEY (user_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS customer_news_waiting_idx ON customer_news (user_id) WHERE sent_at IS NULL;
ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied', 'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale', 'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed', 'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided', 'documents_submitted', 'documents_reviewed', 'shop_rated', 'owner_reported', 'report_decided', 'owner_warned', 'shop_documents_submitted', 'service_documents_submitted', 'shop_withdrawal_requested', 'service_withdrawal_requested', 'shop_policy_agreed', 'service_policy_agreed', 'shop_id_flagged', 'service_id_flagged', 'shop_rating_low', 'service_rating_low', 'shop_sold_out', 'product_sold_out', 'account_status', 'owner_updated', 'product_hidden', 'service_hidden', 'password_reset', 'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access', 'shop_page_cleared', 'service_page_cleared', 'package_submitted', 'package_reviewed', 'owner_sale_saved', 'support_message', 'support_reply', 'dealer_applied', 'dealer_decided', 'dealer_sale', 'dealer_withdrawal_requested', 'mesob_message', 'shop_news'));
