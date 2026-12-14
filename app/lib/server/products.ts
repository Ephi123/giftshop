import { percentOff, putOnSale, type HolidaySale } from "../holidaySale";
import { readGiftFit } from "../giftFinder";
import type { Product } from "../shop";

export const productSelectQuery = `
  SELECT p.id::text AS id, p.name, p.category_id::text AS category_id, categories.name AS category, p.price::float8 AS price,
         p.description, p.background_color AS color, p.tag, p.animation, p.gift_fit,
         p.stock_quantity::float8 AS "stockQuantity", p.created_at AS "createdAt",
         p.sale_unit, p.unit_step::float8 AS unit_step,
         (SELECT business_name FROM shop_owner_profiles WHERE user_id = p.owner_id) AS seller,
         (SELECT json_build_object('average', round(avg(ratings.stars), 1)::float8, 'count', count(*)) FROM shop_ratings ratings
           WHERE ratings.product_id = p.id AND NOT ratings.hidden HAVING count(*) > 0) AS rating,
         COALESCE((
           SELECT json_agg(base_images.image_url ORDER BY base_images.position)
             FROM product_images base_images
            WHERE base_images.product_id = p.id AND base_images.color_option_id IS NULL
         ), '[]'::json) AS base_images,
         COALESCE((
           SELECT json_agg(json_build_object(
             'name', color_options.name,
             'hex', color_options.swatch_hex,
             'images', COALESCE((
               SELECT json_agg(color_images.image_url ORDER BY color_images.position)
                 FROM product_images color_images
                WHERE color_images.color_option_id = color_options.id
             ), '[]'::json)
           ) ORDER BY color_options.position)
             FROM product_color_options color_options
            WHERE color_options.product_id = p.id
         ), '[]'::json) AS colors,
         COALESCE((
           SELECT json_agg(size_options.name ORDER BY size_options.position)
             FROM product_size_options size_options
            WHERE size_options.product_id = p.id
         ), '[]'::json) AS sizes
    FROM products p
    JOIN categories ON categories.id = p.category_id
`;

export function mapProductRecord(row: Record<string, unknown>): Product {
  const images = Array.isArray(row.base_images)
    ? row.base_images.filter((image): image is string => typeof image === "string")
    : [];
  return {
    id: String(row.id),
    createdAt: new Date(String(row.createdAt)).toISOString(),
    name: String(row.name),
    category: String(row.category),
    price: Number(row.price),
    description: String(row.description),
    image: images[0] || "",
    color: String(row.color),
    ...(typeof row.tag === "string" ? { tag: row.tag } : {}),
    stockQuantity: Number(row.stockQuantity),
    ...(row.sale_unit === "kg" ? { saleUnit: "kg" as const, unitStep: Number(row.unit_step) } : {}),
    ...(typeof row.animation === "string" ? { animation: row.animation } : {}),
    ...(row.gift_fit ? { fit: readGiftFit(row.gift_fit) } : {}),
    ...(images.length > 1 ? { gallery: images.slice(1) } : {}),
    ...(Array.isArray(row.colors) && row.colors.length ? { colors: row.colors } : {}),
    ...(Array.isArray(row.sizes) && row.sizes.length ? { sizes: row.sizes } : {}),
    ...(typeof row.seller === "string" ? { seller: row.seller } : {}),
    ...(row.rating && typeof row.rating === "object" ? { rating: row.rating as { average: number; count: number } } : {}),
  };
}

/** A product as customers see it: at the sale price while its category is on sale. */
export function mapProductForShop(row: Record<string, unknown>, sale: HolidaySale | null): Product {
  const product = mapProductRecord(row);
  return putOnSale(product, percentOff(sale, product.id, String(row.category_id)));
}
