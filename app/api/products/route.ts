import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { loadActiveSale } from "../../lib/server/holidaySale";
import { mapProductForShop, productSelectQuery } from "../../lib/server/products";
import { isProduct } from "../../lib/shop";
import { checkGiftFit } from "../../lib/giftFinder";
import { isGifSource, isUploadedFile, isUploadedMedia } from "../../lib/productMedia";
import { firstError, hasErrors, validateProduct } from "../../lib/validation";
import type { Product } from "../../lib/shop";
import { quantityStep } from "../../lib/units";
import { storePhotos } from "../../lib/server/storage";

export async function GET(request: Request) {
  const adminView = new URL(request.url).searchParams.get("admin") === "1";
  if (adminView) {
    const access = await requireAdmin("catalog");
    if (!access.ok) return access.response;
  }
  try {
    // Columns such as sale_unit come from the start-up upgrade.
    await ensureSchema();
    const result = await getDb().query(
      `${productSelectQuery}
        WHERE p.is_active = true ${adminView ? "AND p.owner_id IS NULL" : "AND p.stock_quantity > 0"}
        ORDER BY p.created_at DESC`,
    );
    // Admins edit the usual prices; customers get the sale price.
    const sale = adminView ? null : await loadActiveSale();
    return NextResponse.json(result.rows.map((row) => mapProductForShop(row as Record<string, unknown>, sale)));
  } catch {
    return NextResponse.json({ error: "The product catalog could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 5_000_000) {
    return NextResponse.json({ error: "Product image data is too large." }, { status: 413 });
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Product data must be valid JSON." }, { status: 400 });
  }
  // Says what is wrong with the ages, instead of "details are invalid".
  const checkedFit = typeof input === "object" && input !== null && "fit" in input ? checkGiftFit(input.fit) : null;
  if (checkedFit && "error" in checkedFit) return NextResponse.json({ error: checkedFit.error }, { status: 400 });
  if (!isProduct(input)) {
    return NextResponse.json({ error: "Product details or stock quantity are invalid." }, { status: 400 });
  }
  const product = input as Product;
  const productErrors = validateProduct({
    name: product.name,
    category: product.category,
    price: product.price,
    stockQuantity: product.stockQuantity ?? "",
    saleUnit: product.saleUnit === "kg" ? "kg" : "piece",
    description: product.description,
    image: product.image,
    galleryUrls: (product.gallery || []).filter((image) => !isUploadedMedia(image)),
    colors: product.colors || [],
    sizes: product.sizes || [],
    tag: product.tag || "",
  });
  if (!/^#[0-9a-f]{6}$/i.test(product.color)) productErrors.tag ||= "Choose a valid image background colour.";
  if ((product.gallery || []).some((image) => !isUploadedMedia(image) && !/^https?:\/\//i.test(image))) {
    productErrors.gallery ||= "Each gallery image must be a full https:// link or an uploaded photo, GIF or video.";
  }
  if (product.animation && !(isUploadedFile(product.animation) && isGifSource(product.animation))) {
    productErrors.gallery ||= "The product's GIF isn't valid. Please save the product again.";
  }
  if (hasErrors(productErrors)) {
    return NextResponse.json({ error: firstError(productErrors) }, { status: 400 });
  }
  if (
    typeof product.stockQuantity !== "number" ||
    (product.saleUnit !== "kg" && !Number.isInteger(product.stockQuantity)) ||
    product.stockQuantity < 0 ||
    !product.image.trim()
  ) {
    return NextResponse.json({ error: "A primary image and nonnegative stock quantity are required." }, { status: 400 });
  }

  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const category = await client.query<{ id: string }>(
      `INSERT INTO categories (name, slug)
       VALUES ($1, $2)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [
        product.category.trim(),
        product.category.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
      ],
    );
    const categoryId = category.rows[0]?.id;
    if (!categoryId) throw new Error("Category could not be saved.");

    const productId = product.id && /^[0-9a-f-]{36}$/i.test(product.id) ? product.id : randomUUID();
    // A shop owner's product is theirs to change; the admin approves or hides it in Shop owners.
    const owned = await client.query("SELECT 1 FROM products WHERE id = $1 AND owner_id IS NOT NULL", [productId]);
    if (owned.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This product belongs to a shop owner. Manage it in Admin → Shop owners." }, { status: 409 });
    }
    await client.query(
      `INSERT INTO products
         (id, category_id, name, description, price, stock_quantity, background_color, tag, sale_unit, unit_step, animation, gift_fit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET
         category_id = EXCLUDED.category_id,
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         price = EXCLUDED.price,
         stock_quantity = EXCLUDED.stock_quantity,
         background_color = EXCLUDED.background_color,
         tag = EXCLUDED.tag,
         sale_unit = EXCLUDED.sale_unit,
         unit_step = EXCLUDED.unit_step,
         animation = EXCLUDED.animation,
         gift_fit = COALESCE(EXCLUDED.gift_fit, products.gift_fit)`,
      [
        productId,
        categoryId,
        product.name.trim(),
        product.description.trim(),
        product.price,
        product.stockQuantity,
        product.color,
        product.tag || null,
        product.saleUnit === "kg" ? "kg" : "piece",
        product.saleUnit === "kg" ? quantityStep(product) : 1,
        product.animation || null,
        checkedFit?.fit ?? null,
      ],
    );

    await client.query("DELETE FROM product_images WHERE product_id = $1", [productId]);
    await client.query("DELETE FROM product_color_options WHERE product_id = $1", [productId]);
    await client.query("DELETE FROM product_size_options WHERE product_id = $1", [productId]);

    // New photos go to cloud storage (when it is set up); web links and saved ones stay as they are.
    const baseImages = await storePhotos(Array.from(new Set([product.image, ...(product.gallery || [])])).filter(Boolean), "products");
    for (const [position, image] of baseImages.entries()) {
      await client.query(
        `INSERT INTO product_images (product_id, image_url, position, is_primary)
         VALUES ($1, $2, $3, $4)`,
        [productId, image, position, position === 0],
      );
    }

    for (const [position, option] of (product.colors || []).entries()) {
      const color = await client.query<{ id: string }>(
        `INSERT INTO product_color_options (product_id, name, swatch_hex, position)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [productId, option.name, option.hex, position],
      );
      const colorId = color.rows[0]?.id;
      if (!colorId) throw new Error("Product color could not be saved.");
      for (const [imagePosition, image] of (await storePhotos(option.images || [], "products")).entries()) {
        await client.query(
          `INSERT INTO product_images
             (product_id, color_option_id, image_url, position, is_primary)
           VALUES ($1, $2, $3, $4, $5)`,
          [productId, colorId, image, imagePosition, imagePosition === 0],
        );
      }
    }
    for (const [position, size] of (product.sizes || []).entries()) {
      await client.query(
        "INSERT INTO product_size_options (product_id, name, position) VALUES ($1, $2, $3)",
        [productId, size, position],
      );
    }
    await client.query("COMMIT");
    return NextResponse.json({ id: productId }, { status: 201 });
  } catch {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "The product could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE(request: Request) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "A valid product ID is required." }, { status: 400 });
  }
  try {
    const result = await getDb().query(
      "UPDATE products SET is_active = false WHERE id = $1 AND owner_id IS NULL RETURNING id",
      [id],
    );
    if (!result.rowCount) return NextResponse.json({ error: "Product not found." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "The product could not be removed." }, { status: 500 });
  }
}
