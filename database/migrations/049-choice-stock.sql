-- Stock for each choice (migration 049): a product's choices (shoe sizes 38, 39…, S, M, L) may each
-- count their own stock; the product's stock is then their total. NULL: the choice uses the product's stock.
ALTER TABLE product_size_options ADD COLUMN IF NOT EXISTS stock numeric(12, 3) CHECK (stock IS NULL OR stock >= 0);
