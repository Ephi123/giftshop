-- 029: the shop products an owner offers with a service; adding them to a booking is up to the customer.
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

-- The shop products an owner offers with a service. Customers may add them to the booking, or not.
ALTER TABLE services ADD COLUMN IF NOT EXISTS product_ids uuid[] NOT NULL DEFAULT '{}';
