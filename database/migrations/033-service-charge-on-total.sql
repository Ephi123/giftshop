-- 033: Mesbo's service charge is no longer added to each product. Customers see the owner's
-- own price; at checkout the products and packages in the bag are added up, and the charge
-- (the admin's bands: a fixed amount below the low limit, a percent up to the high limit, a
-- fixed amount above) is worked out once from that total. Each order keeps the charge it paid.
-- The app applies this itself on start-up.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_charge numeric(12, 2) NOT NULL DEFAULT 0 CHECK (service_charge >= 0);
UPDATE products SET price = owner_price WHERE owner_id IS NOT NULL AND owner_price IS NOT NULL AND price <> owner_price;

-- A booked service is charged by bands of its price too (a fixed amount below the low limit, a
-- percent up to the high limit, a fixed amount above), added at checkout; services show the
-- owner's own price. The bands start as the one amount Mesbo used to add to every service.
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS low_limit numeric(12, 2) CHECK (low_limit > 0);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS low_fee numeric(12, 2) CHECK (low_fee >= 0);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS service_percent numeric(5, 2) CHECK (service_percent BETWEEN 0 AND 100);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS high_limit numeric(12, 2) CHECK (high_limit > 0);
ALTER TABLE service_settings ADD COLUMN IF NOT EXISTS high_fee numeric(12, 2) CHECK (high_fee >= 0);
UPDATE service_settings SET low_limit = 10000000, low_fee = admin_fee, service_percent = 0, high_limit = 10000000, high_fee = admin_fee
 WHERE low_limit IS NULL;
