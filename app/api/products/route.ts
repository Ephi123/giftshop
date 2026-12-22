import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { loadActiveSale } from "../../lib/server/holidaySale";
import { checkProductInput, mapProductForShop, productSelectQuery, saveProductOptions, storeProductPictures } from "../../lib/server/products";
import { quantityStep, asSaleUnit } from "../../lib/units";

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
  if (length > 10_000_000) {
    return NextResponse.json({ error: "These photos are too large together. Remove some, or save now and add the rest with Edit." }, { status: 413 });
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Product data must be valid JSON." }, { status: 400 });
  }
  const checked = checkProductInput(input);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });

  await ensureSchema();
  const client = await getDb().connect();
  try {
    const product = await storeProductPictures(checked.product);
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
         (id, category_id, name, description, price, stock_quantity, background_color, tag, sale_unit, unit_step, animation, gift_fit, parcel)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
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
         gift_fit = COALESCE(EXCLUDED.gift_fit, products.gift_fit),
         parcel = EXCLUDED.parcel`,
      [
        productId,
        categoryId,
        product.name.trim(),
        product.description.trim(),
        product.price,
        product.stockQuantity,
        product.color,
        product.tag || null,
        asSaleUnit(product.saleUnit),
        quantityStep(product),
        product.animation || null,
        checked.fit,
        product.parcel ?? "small",
      ],
    );

    await saveProductOptions(client, productId, product);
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
