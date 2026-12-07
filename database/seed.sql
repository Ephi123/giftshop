-- Optional Mesbo starter catalog for a fresh local development database.
BEGIN;

INSERT INTO categories (name, slug) VALUES
  ('Flowers', 'flowers'),
  ('For the home', 'for-the-home'),
  ('Treats', 'treats'),
  ('Little keepsakes', 'little-keepsakes')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO products
  (id, category_id, name, description, price, stock_quantity, background_color, tag)
SELECT seed.id::uuid, categories.id, seed.name, seed.description, seed.price,
       seed.stock_quantity, seed.background_color, seed.tag
  FROM (VALUES
    ('10000000-0000-4000-8000-000000000001', 'flowers', 'The Sunny Day Bunch', 'Seasonal stems, wrapped by hand.', 42.00, 16, '#f6e8df', 'Bestseller'),
    ('10000000-0000-4000-8000-000000000002', 'for-the-home', 'Little Rituals Candle', 'A soft, slow-burning Sunday scent.', 28.00, 12, '#e8e9df', NULL),
    ('10000000-0000-4000-8000-000000000003', 'for-the-home', 'Good Morning Mug', 'Hand-thrown stoneware for daily comforts.', 24.00, 20, '#eee2d1', 'Small joy'),
    ('10000000-0000-4000-8000-000000000004', 'for-the-home', 'Soft Landing Throw', 'A little extra cozy for their favorite chair.', 68.00, 9, '#e6e9e3', NULL),
    ('10000000-0000-4000-8000-000000000005', 'treats', 'The Sweet Note Box', 'Small-batch chocolates for a big-day feeling.', 36.00, 14, '#f1e1dc', 'Made nearby'),
    ('10000000-0000-4000-8000-000000000006', 'little-keepsakes', 'Weekend Pages Journal', 'For lists, daydreams, and everything in between.', 22.00, 18, '#ebe5d8', NULL)
  ) AS seed(id, category_slug, name, description, price, stock_quantity, background_color, tag)
  JOIN categories ON categories.slug = seed.category_slug
ON CONFLICT (id) DO NOTHING;

INSERT INTO product_images (product_id, image_url, position, is_primary)
SELECT seed.product_id::uuid, seed.image_url, seed.position, seed.position = 0
  FROM (VALUES
    ('10000000-0000-4000-8000-000000000001', 'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=800&q=85', 0),
    ('10000000-0000-4000-8000-000000000001', 'https://images.unsplash.com/photo-1494972308805-463bc619d34e?auto=format&fit=crop&w=1000&q=85', 1),
    ('10000000-0000-4000-8000-000000000002', 'https://images.unsplash.com/photo-1603006905003-be475563bc59?auto=format&fit=crop&w=800&q=85', 0),
    ('10000000-0000-4000-8000-000000000002', 'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=1000&q=85', 1),
    ('10000000-0000-4000-8000-000000000003', 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=800&q=85', 0),
    ('10000000-0000-4000-8000-000000000003', 'https://images.unsplash.com/photo-1577937927133-66ef06acdf18?auto=format&fit=crop&w=1000&q=85', 1),
    ('10000000-0000-4000-8000-000000000004', 'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=800&q=85', 0),
    ('10000000-0000-4000-8000-000000000004', 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=1000&q=85', 1),
    ('10000000-0000-4000-8000-000000000005', 'https://images.unsplash.com/photo-1548907040-4d42faa8c8b2?auto=format&fit=crop&w=800&q=85', 0),
    ('10000000-0000-4000-8000-000000000005', 'https://images.unsplash.com/photo-1481391319762-47dff72954d9?auto=format&fit=crop&w=1000&q=85', 1),
    ('10000000-0000-4000-8000-000000000006', 'https://images.unsplash.com/photo-1531346878377-a5be20888e57?auto=format&fit=crop&w=800&q=85', 0),
    ('10000000-0000-4000-8000-000000000006', 'https://images.unsplash.com/photo-1517842645767-c639042777db?auto=format&fit=crop&w=1000&q=85', 1)
  ) AS seed(product_id, image_url, position)
 WHERE EXISTS (SELECT 1 FROM products WHERE products.id = seed.product_id::uuid)
ON CONFLICT DO NOTHING;

INSERT INTO product_color_options (product_id, name, swatch_hex, position)
SELECT seed.product_id::uuid, seed.name, seed.swatch_hex, seed.position
  FROM (VALUES
    ('10000000-0000-4000-8000-000000000001', 'Highland green', '#59724f', 0),
    ('10000000-0000-4000-8000-000000000001', 'Sunrise', '#d59b46', 1),
    ('10000000-0000-4000-8000-000000000002', 'Limestone', '#d9d3c7', 0),
    ('10000000-0000-4000-8000-000000000002', 'Clay', '#b76c50', 1),
    ('10000000-0000-4000-8000-000000000003', 'Oat', '#d7c8ac', 0),
    ('10000000-0000-4000-8000-000000000003', 'Forest', '#52694e', 1),
    ('10000000-0000-4000-8000-000000000006', 'Sand', '#d6c3a3', 0),
    ('10000000-0000-4000-8000-000000000006', 'Rust', '#a65c4c', 1)
  ) AS seed(product_id, name, swatch_hex, position)
ON CONFLICT (product_id, name) DO NOTHING;

INSERT INTO product_size_options (product_id, name, position)
SELECT seed.product_id::uuid, seed.name, seed.position
  FROM (VALUES
    ('10000000-0000-4000-8000-000000000001', 'Petite', 0),
    ('10000000-0000-4000-8000-000000000001', 'Classic', 1),
    ('10000000-0000-4000-8000-000000000001', 'Grande', 2),
    ('10000000-0000-4000-8000-000000000002', 'Small', 0),
    ('10000000-0000-4000-8000-000000000002', 'Standard', 1),
    ('10000000-0000-4000-8000-000000000003', '12 oz', 0),
    ('10000000-0000-4000-8000-000000000004', 'Throw', 0),
    ('10000000-0000-4000-8000-000000000004', 'Oversized', 1),
    ('10000000-0000-4000-8000-000000000005', 'Box of 6', 0),
    ('10000000-0000-4000-8000-000000000005', 'Box of 12', 1),
    ('10000000-0000-4000-8000-000000000006', 'A5', 0)
  ) AS seed(product_id, name, position)
ON CONFLICT (product_id, name) DO NOTHING;

COMMIT;
