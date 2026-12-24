-- Mesob's extra on owners' prices (migration 053): the admin sets one percent for shop owners' products
-- and one for service owners' services. Customers see the price with it included; owners still get
-- their own price. A shop product's customer price (products.price) is its owner's price plus the
-- percent; choices and services add it when they are shown and sold.
CREATE TABLE IF NOT EXISTS mesob_markups (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  shop_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (shop_percent BETWEEN 0 AND 50),
  service_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (service_percent BETWEEN 0 AND 50),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO mesob_markups (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
UPDATE products SET price = round(products.owner_price * (1 + markups.shop_percent / 100), 2)
  FROM mesob_markups markups
 WHERE products.owner_id IS NOT NULL AND products.owner_price IS NOT NULL
   AND products.price <> round(products.owner_price * (1 + markups.shop_percent / 100), 2);
