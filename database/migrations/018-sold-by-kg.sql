-- 018: products sold by the kilogram (tef, shiro, berbere...).
-- The admin sets a price per kg and the step customers buy in (250 g, 500 g or 1 kg).
-- Stock and order quantities become kilograms for those products (e.g. 2.5).
-- The app applies this itself on start-up; run it by hand only for a database the app doesn't manage.

ALTER TABLE products ADD COLUMN IF NOT EXISTS sale_unit text NOT NULL DEFAULT 'piece';
ALTER TABLE products ADD COLUMN IF NOT EXISTS unit_step numeric(6, 3) NOT NULL DEFAULT 1;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_sale_unit_check;
ALTER TABLE products ADD CONSTRAINT products_sale_unit_check CHECK (
  (sale_unit = 'piece' AND unit_step = 1) OR (sale_unit = 'kg' AND unit_step IN (0.25, 0.5, 1)));
ALTER TABLE products ALTER COLUMN stock_quantity TYPE numeric(12, 3);

ALTER TABLE order_items ADD COLUMN IF NOT EXISTS sale_unit text NOT NULL DEFAULT 'piece';
ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_sale_unit_check;
ALTER TABLE order_items ADD CONSTRAINT order_items_sale_unit_check CHECK (sale_unit IN ('piece', 'kg'));
ALTER TABLE order_items ALTER COLUMN quantity TYPE numeric(12, 3);
