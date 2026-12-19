-- Migration 043: customer support conversations, answered by the support team.
-- Customer support: customers (and owners and delivery people) write to Mesob; the support team
-- (full admins and admins given "Customer support") answer. One conversation per question.
CREATE TABLE IF NOT EXISTS support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 2 AND 120),
  -- The order it is about, if any.
  order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  -- Who on the team is answering it; nobody yet when NULL.
  assigned_to uuid REFERENCES app_users(id) ON DELETE SET NULL,
  -- Whose turn it is: the team's after the customer writes, the customer's after an answer.
  waiting_on text NOT NULL DEFAULT 'support' CHECK (waiting_on IN ('support', 'customer')),
  customer_read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The last message.
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_conversations_queue_idx ON support_conversations(status, waiting_on, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_customer_idx ON support_conversations(customer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_assigned_idx ON support_conversations(assigned_to, status);
CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  from_support boolean NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  -- The moment it was written (not the transaction's start), so the order is exact.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS support_messages_conversation_idx ON support_messages(conversation_id, created_at);
ALTER TABLE support_messages ALTER COLUMN created_at SET DEFAULT clock_timestamp();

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
                        'fees_changed', 'rating_hidden', 'admin_access', 'delivery_access', 'shop_page_cleared', 'service_page_cleared',
                        'package_submitted', 'package_reviewed', 'owner_sale_saved',
                        'support_message', 'support_reply'));
