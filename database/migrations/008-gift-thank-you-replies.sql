-- Thank-you replies: after opening a gift message, the recipient can record or
-- upload a short video or voice message back. The sender sees it in My orders.
BEGIN;

CREATE TABLE IF NOT EXISTS gift_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '',
  media_type gift_media_type NOT NULL,
  media_content_type text NOT NULL,
  media_file_name text NOT NULL,
  media_data_base64 text NOT NULL,
  media_size_bytes bigint NOT NULL CHECK (media_size_bytes > 0),
  seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gift_replies_gift_created_idx
  ON gift_replies(gift_id, created_at);

ALTER TABLE user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;

ALTER TABLE user_notifications
  ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied'));

COMMIT;
