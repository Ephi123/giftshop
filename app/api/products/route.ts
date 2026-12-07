import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "../../../auth";
import { getDb } from "../../lib/server/db";
import { mapProductRecord, productSelectQuery } from "../../lib/server/products";
import { isProduct } from "../../lib/shop";
import type { Product } from "../../lib/shop";

async function isAdmin() {
  const session = await auth();
  return Boolean(session?.user?.id && session.user.roles.includes("admin"));
}

export async function GET(request: Request) {
  const adminView = new URL(request.url).searchParams.get("admin") === "1";
  if (adminView && !(await isAdmin())) {
    return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
  }
  try {
    const result = await getDb().query(
      `${productSelectQuery}
        WHERE p.is_active = true ${adminView ? "" : "AND p.stock_quantity > 0"}
        ORDER BY p.created_at DESC`,
    );
    return NextResponse.json(result.rows.map((row) => mapProductRecord(row as Record<string, unknown>)));
  } catch {
    return NextResponse.json({ error: "The product catalog could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
  }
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
  if (!isProduct(input)) {
    return NextResponse.json({ error: "Product details or stock quantity are invalid." }, { status: 400 });
  }
  const product = input as Product;
  if (
    !Number.isInteger(product.stockQuantity) ||
    (product.stockQuantity as number) < 0 ||
    !product.image.trim()
  ) {
    return NextResponse.json({ error: "A primary image and nonnegative stock quantity are required." }, { status: 400 });
  }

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
    await client.query(
      `INSERT INTO products
         (id, category_id, name, description, price, stock_quantity, background_color, tag)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET
         category_id = EXCLUDED.category_id,
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         price = EXCLUDED.price,
         stock_quantity = EXCLUDED.stock_quantity,
         background_color = EXCLUDED.background_color,
         tag = EXCLUDED.tag`,
      [
        productId,
        categoryId,
        product.name.trim(),
        product.description.trim(),
        product.price,
        product.stockQuantity,
        product.color,
        product.tag || null,
      ],
    );

    await client.query("DELETE FROM product_images WHERE product_id = $1", [productId]);
    await client.query("DELETE FROM product_color_options WHERE product_id = $1", [productId]);
    await client.query("DELETE FROM product_size_options WHERE product_id = $1", [productId]);

    const baseImages = Array.from(new Set([product.image, ...(product.gallery || [])])).filter(Boolean);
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
      for (const [imagePosition, image] of (option.images || []).entries()) {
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
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
  }
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "A valid product ID is required." }, { status: 400 });
  }
  try {
    const result = await getDb().query(
      "UPDATE products SET is_active = false WHERE id = $1 RETURNING id",
      [id],
    );
    if (!result.rowCount) return NextResponse.json({ error: "Product not found." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "The product could not be removed." }, { status: 500 });
  }
}
