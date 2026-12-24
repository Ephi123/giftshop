-- Who an order is for (migration 058): for_self, the buyer is receiving it; otherwise it's a gift
-- for someone else. A gift without a gift message still texts the recipient a link to confirm
-- where to deliver it: recipient_code is that link's code (a gift message has its own code).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS for_self boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS recipient_code text UNIQUE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS notify_recipient boolean NOT NULL DEFAULT true;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS recipient_notified_at timestamptz;
