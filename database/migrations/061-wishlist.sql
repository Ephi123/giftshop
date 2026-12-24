-- The wishlist (migration 061): products a customer saved with ♡ (Account → Saved).
CREATE TABLE IF NOT EXISTS customer_wishlist (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);
