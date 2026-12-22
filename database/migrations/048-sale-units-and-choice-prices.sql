-- More ways to sell (migration 048): counted units (piece, pair, box, dozen, bunch, set) in whole
-- numbers, and measured ones in steps: kg (0.25, 0.5, 1), g counted in 100 g (0.5, 1), litre
-- (0.25, 0.5, 1) and metre (0.5, 1). A product's choices (sizes such as Small, Big or 1 L, 2 L)
-- may each have their own price; NULL: the product's price.
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_sale_unit_check;
ALTER TABLE products ADD CONSTRAINT products_sale_unit_check CHECK (
  (sale_unit IN ('piece', 'pair', 'box', 'dozen', 'bunch', 'set') AND unit_step = 1)
  OR (sale_unit IN ('kg', 'l') AND unit_step IN (0.25, 0.5, 1))
  OR (sale_unit IN ('g', 'm') AND unit_step IN (0.5, 1)));
ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_sale_unit_check;
ALTER TABLE order_items ADD CONSTRAINT order_items_sale_unit_check
  CHECK (sale_unit IN ('piece', 'pair', 'box', 'dozen', 'bunch', 'set', 'kg', 'g', 'l', 'm'));
ALTER TABLE product_size_options ADD COLUMN IF NOT EXISTS price numeric(12, 2) CHECK (price IS NULL OR price > 0);
