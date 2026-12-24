-- Extra shipping (migration 057): when the delivery spot moves after the order was paid, the fee is
-- worked out again; if it is higher, the buyer pays the difference before the order can ship
-- (an order paid on delivery: the delivery person collects it).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS extra_shipping_due numeric(12, 2) NOT NULL DEFAULT 0 CHECK (extra_shipping_due >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS extra_shipping_paid numeric(12, 2) NOT NULL DEFAULT 0 CHECK (extra_shipping_paid >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS extra_shipping_km numeric(8, 1);
-- What a payment is for: the order, or extra shipping on it; etb_amount: the birr it covers.
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'order' CHECK (purpose IN ('order', 'extra_shipping'));
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS etb_amount numeric(12, 2);
