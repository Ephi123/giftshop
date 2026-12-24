import type { PoolClient } from "pg";
import { percentOff, putOnSale, type ActiveSale } from "../holidaySale";
import { checkGiftFit, everyone, readGiftFit, type GiftFit } from "../giftFinder";
import { isGifSource, isUploadedFile, isUploadedMedia } from "../productMedia";
import { isProduct, type Product } from "../shop";
import { isParcelSize } from "../shipping";
import { quantityStep, isSaleUnit, soldByAmount, asSaleUnit } from "../units";
import { firstError, hasErrors, validateProduct } from "../validation";
import { storePhotos } from "./storage";
import { SHOP_MARKUP_SQL } from "./markups";

export const productSelectQuery = `
  SELECT p.id::text AS id, p.name, p.category_id::text AS category_id, categories.name AS category, p.price::float8 AS price, p.owner_price::float8 AS owner_price,
         p.description, p.background_color AS color, p.tag, p.animation, p.gift_fit, p.parcel,
         p.stock_quantity::float8 AS "stockQuantity", p.created_at AS "createdAt",
         p.sale_unit, p.unit_step::float8 AS unit_step,
         (SELECT business_name FROM shop_owner_profiles WHERE user_id = p.owner_id) AS seller,
         (SELECT page_id::text FROM shop_owner_profiles WHERE user_id = p.owner_id) AS seller_id,
         (SELECT city_id::text FROM shop_owner_profiles WHERE user_id = p.owner_id) AS seller_city_id,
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
         ), '[]'::json) AS sizes,
         -- What customers pay for each choice: a shop owner's price has Mesob's percent on it.
         (SELECT json_object_agg(size_prices.name, round(size_prices.price * CASE WHEN p.owner_id IS NULL THEN 1 ELSE ${SHOP_MARKUP_SQL} END, 2)::float8)
            FROM product_size_options size_prices
           WHERE size_prices.product_id = p.id AND size_prices.price IS NOT NULL) AS size_prices,
         -- The owner's own choice prices, for their forms.
         (SELECT json_object_agg(size_owner.name, size_owner.price::float8)
            FROM product_size_options size_owner
           WHERE size_owner.product_id = p.id AND size_owner.price IS NOT NULL) AS size_owner_prices,
         (SELECT json_object_agg(size_stock.name, size_stock.stock::float8)
            FROM product_size_options size_stock
           WHERE size_stock.product_id = p.id AND size_stock.stock IS NOT NULL) AS size_stock
    FROM products p
    JOIN categories ON categories.id = p.category_id
`;

/**
 * A shop owner's product as they set it: their own price and choice prices, without Mesob's percent.
 * ownerPrice: products.owner_price.
 */
export function mapOwnerProductRecord(row: Record<string, unknown>, ownerPrice: number): Product {
  const product = { ...mapProductRecord(row), price: ownerPrice };
  const own = row.size_owner_prices;
  if (own && typeof own === "object") product.sizePrices = own as Record<string, number>;
  else delete product.sizePrices;
  return product;
}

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
    ...(isSaleUnit(row.sale_unit) && row.sale_unit !== "piece" ? { saleUnit: row.sale_unit, ...(soldByAmount({ saleUnit: row.sale_unit }) ? { unitStep: Number(row.unit_step) } : {}) } : {}),
    ...(typeof row.animation === "string" ? { animation: row.animation } : {}),
    ...(row.gift_fit ? { fit: readGiftFit(row.gift_fit) } : {}),
    ...(isParcelSize(row.parcel) && row.parcel !== "small" ? { parcel: row.parcel } : {}),
    ...(images.length > 1 ? { gallery: images.slice(1) } : {}),
    ...(Array.isArray(row.colors) && row.colors.length ? { colors: row.colors } : {}),
    ...(Array.isArray(row.sizes) && row.sizes.length ? { sizes: row.sizes } : {}),
    ...(row.size_prices && typeof row.size_prices === "object" ? { sizePrices: row.size_prices as Record<string, number> } : {}),
    ...(row.size_stock && typeof row.size_stock === "object" ? { sizeStock: row.size_stock as Record<string, number> } : {}),
    ...(typeof row.seller === "string" ? { seller: row.seller } : {}),
    ...(typeof row.seller_id === "string" ? { sellerId: row.seller_id } : {}),
    ...(typeof row.seller_city_id === "string" ? { sellerCityId: row.seller_city_id } : {}),
    ...(row.rating && typeof row.rating === "object" ? { rating: row.rating as { average: number; count: number } } : {}),
  };
}

/** A product as customers see it: at the sale price while its category is on sale. */
export function mapProductForShop(row: Record<string, unknown>, sale: ActiveSale | null): Product {
  const product = mapProductRecord(row);
  return putOnSale(product, percentOff(sale, product.id, String(row.category_id)));
}

/**
 * Checks a product from the product form; the admin's products and the shop owners' pass the same
 * checks. fit is null when it wasn't sent.
 */
export function checkProductInput(input: unknown): { product: Product; fit: GiftFit | null } | { error: string } {
  // Says what is wrong with the ages, instead of "details are invalid".
  const checkedFit = typeof input === "object" && input !== null && "fit" in input ? checkGiftFit(input.fit) : null;
  if (checkedFit && "error" in checkedFit) return { error: checkedFit.error };
  if (!isProduct(input)) return { error: "Product details or stock quantity are invalid." };
  const product = input;
  const errors = validateProduct({
    name: product.name,
    category: product.category,
    price: product.price,
    stockQuantity: product.stockQuantity ?? "",
    saleUnit: asSaleUnit(product.saleUnit),
    description: product.description,
    image: product.image,
    galleryUrls: (product.gallery || []).filter((image) => !isUploadedMedia(image)),
    colors: product.colors || [],
    sizes: product.sizes || [],
    tag: product.tag || "",
  });
  if (!/^#[0-9a-f]{6}$/i.test(product.color)) errors.tag ||= "Choose a valid image background colour.";
  if ((product.gallery || []).some((image) => !isUploadedMedia(image) && !/^https?:\/\//i.test(image))) {
    errors.gallery ||= "Each gallery image must be a full https:// link or an uploaded photo, GIF or video.";
  }
  if (product.animation && !(isUploadedFile(product.animation) && isGifSource(product.animation))) {
    errors.gallery ||= "The product's GIF isn't valid. Please save the product again.";
  }
  if (hasErrors(errors)) return { error: firstError(errors) };
  if (typeof product.stockQuantity !== "number" || !product.image.trim()) {
    return { error: "Add a main picture and how many are in stock." };
  }
  // With a stock for each choice, every choice counts one and the product's stock is their total.
  if (product.sizeStock && Object.keys(product.sizeStock).length) {
    const sizes = product.sizes || [];
    if (sizes.some((size) => product.sizeStock?.[size] === undefined)) return { error: "Enter the stock of every choice, or turn off stock for each choice." };
    product.stockQuantity = Math.round(sizes.reduce((sum, size) => sum + (product.sizeStock?.[size] ?? 0), 0) * 1000) / 1000;
  } else delete product.sizeStock;
  return { product, fit: checkedFit?.fit ?? null };
}

/** Every picture of a product: the main ones, and each colour's. */
export const productPictures = (product: Product) =>
  [product.image, ...(product.gallery || []), ...(product.colors || []).flatMap((color) => color.images || [])].filter(Boolean);

/** New photos go to cloud storage (when it is set up); web links and saved ones stay as they are. */
export async function storeProductPictures(product: Product): Promise<Product> {
  // A picture used twice (the main one and a colour's) is stored once.
  const pictures = Array.from(new Set(productPictures(product)));
  const addresses = await storePhotos(pictures, "products");
  const stored = new Map(pictures.map((picture, index) => [picture, addresses[index]]));
  const at = (picture: string) => stored.get(picture) ?? picture;
  return {
    ...product,
    image: at(product.image),
    gallery: Array.from(new Set(product.gallery || [])).filter((picture) => picture && picture !== product.image).map(at),
    colors: (product.colors || []).map((color) => ({ name: color.name.trim(), hex: color.hex, images: Array.from(new Set(color.images || [])).map(at) })),
  };
}

/** Saves a product's pictures, colours (each with its own pictures) and sizes, in place of the old ones. */
export async function saveProductOptions(client: PoolClient, productId: string, product: Product) {
  await client.query("DELETE FROM product_images WHERE product_id = $1", [productId]);
  await client.query("DELETE FROM product_color_options WHERE product_id = $1", [productId]);
  await client.query("DELETE FROM product_size_options WHERE product_id = $1", [productId]);
  const addPictures = async (images: string[], colorId: string | null) => {
    for (const [position, image] of images.entries()) {
      await client.query(
        `INSERT INTO product_images (product_id, color_option_id, image_url, position, is_primary)
         VALUES ($1, $2, $3, $4, $5)`,
        [productId, colorId, image, position, position === 0],
      );
    }
  };
  await addPictures([product.image, ...(product.gallery || [])], null);
  for (const [position, option] of (product.colors || []).entries()) {
    const color = await client.query<{ id: string }>(
      `INSERT INTO product_color_options (product_id, name, swatch_hex, position)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [productId, option.name, option.hex, position],
    );
    await addPictures(option.images || [], color.rows[0].id);
  }
  for (const [position, size] of (product.sizes || []).entries()) {
    await client.query("INSERT INTO product_size_options (product_id, name, position, price, stock) VALUES ($1, $2, $3, $4, $5)",
      [productId, size, position, product.sizePrices?.[size] ?? null, product.sizeStock?.[size] ?? null]);
  }
}

/** Each choice's own stock, kept up to date when only stock changed (nothing else is saved again then). */
export async function saveSizeStock(client: PoolClient, productId: string, product: Product) {
  for (const size of product.sizes || []) {
    await client.query("UPDATE product_size_options SET stock = $3 WHERE product_id = $1 AND name = $2", [productId, size, product.sizeStock?.[size] ?? null]);
  }
}

/** Everything about a product except its stock, as one text: two that are equal look the same to customers. */
export const productFingerprint = (product: Product) => JSON.stringify([
  product.name.trim(), product.description.trim(), product.price, asSaleUnit(product.saleUnit), quantityStep(product),
  product.image, product.gallery || [], product.animation || "", product.color.toLowerCase(), product.tag?.trim() || "",
  (product.colors || []).map((color) => [color.name, color.hex.toLowerCase(), color.images || []]),
  product.sizes || [], Object.entries(product.sizePrices || {}).sort(([a], [b]) => a.localeCompare(b)), readGiftFit(product.fit ?? everyone), product.parcel ?? "small",
]);
