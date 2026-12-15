import type { Pool, PoolClient } from "pg";
import { NextResponse } from "next/server";
import {
  defaultShopFees, shopLimits, type OwnerProduct, type ShopBalance, type ShopDashboard, type ShopFees, type ShopProductForReview,
  type ShopProductInput, type ShopWithdrawal,
} from "../shopOwners";
import { formatPrice } from "../shop";
import { requireRoles } from "./access";
import { ensureSchema, getDb } from "./db";
import { loadBalance } from "./withdrawals";
import { isPublicFileUrl, storePhotos } from "./storage";

type Db = Pool | PoolClient;

// Shop owners' products, their approval, sales, balance and withdrawals. A shop owner's
// product is a row in products like Mesbo's own, so the bag, checkout, stock and delivery
// treat it the same; owner_id says whose it is.

/** The signed-in shop owner, or the answer to send back. */
export async function requireShopOwner(): Promise<
  { ok: true; ownerId: string; businessName: string; categoryId: string; category: string } | { ok: false; response: NextResponse }
> {
  const access = await requireRoles("shop_owner");
  if (!access.ok) return access;
  await ensureSchema();
  const result = await getDb().query<{ businessName: string; categoryId: string; category: string; active: boolean; offReason: string | null }>(
    `SELECT owners.business_name AS "businessName", owners.category_id::text AS "categoryId", categories.name AS category,
            owners.active, owners.off_reason AS "offReason"
       FROM shop_owner_profiles owners JOIN categories ON categories.id = owners.category_id
      WHERE owners.user_id = $1`,
    [access.session.user.id],
  );
  const owner = result.rows[0];
  if (!owner?.active) {
    const error = owner?.offReason
      ? `Your shop account is turned off: ${owner.offReason} Contact Mesbo.`
      : "Your shop account is turned off. Contact Mesbo.";
    return { ok: false, response: NextResponse.json({ error }, { status: 403 }) };
  }
  return { ok: true, ownerId: access.session.user.id, businessName: owner.businessName, categoryId: owner.categoryId, category: owner.category };
}

export async function loadShopFees(db: Db = getDb()): Promise<ShopFees> {
  const result = await db.query<ShopFees>(
    `SELECT low_limit::float8 AS "lowLimit", low_fee::float8 AS "lowFee", service_percent::float8 AS "servicePercent",
            high_limit::float8 AS "highLimit", high_fee::float8 AS "highFee" FROM shop_fee_settings`,
  );
  return result.rows[0] || defaultShopFees;
}

/** Changes Mesbo's service charge bands; bags are charged by them from now on (orders keep theirs). */
export async function saveShopFees(fees: ShopFees) {
  await getDb().query(
    `INSERT INTO shop_fee_settings (id, low_limit, low_fee, service_percent, high_limit, high_fee, updated_at)
     VALUES (true, $1, $2, $3, $4, $5, now())
     ON CONFLICT (id) DO UPDATE SET low_limit = $1, low_fee = $2, service_percent = $3, high_limit = $4, high_fee = $5, updated_at = now()`,
    [fees.lowLimit, fees.lowFee, fees.servicePercent, fees.highLimit, fees.highFee],
  );
}

/** Shown to customers only when the owner shows it, Mesbo approved it, and the owner's account is on. */
export async function syncShown(db: Db, ownerId: string, productId?: string) {
  await db.query(
    `UPDATE products SET is_active = (
        products.owner_active AND products.approved_at IS NOT NULL AND NOT products.hidden_by_admin AND products.removed_at IS NULL
        AND EXISTS (SELECT 1 FROM shop_owner_profiles owners JOIN app_users users ON users.id = owners.user_id
                     WHERE owners.user_id = products.owner_id AND owners.active AND owners.documents_status = 'approved'
                       AND users.account_status = 'active'))
      WHERE owner_id = $1 AND ($2::uuid IS NULL OR id = $2::uuid)`,
    [ownerId, productId ?? null],
  );
}

const reviewOf = (row: { approved_at: Date | null; review_note: string | null }) =>
  row.approved_at ? "approved" as const : row.review_note ? "not-approved" as const : "waiting" as const;

const images = `COALESCE((SELECT json_agg(image_url ORDER BY position) FROM product_images
                  WHERE product_images.product_id = products.id AND color_option_id IS NULL), '[]'::json)`;

// What counts as sold: orders that were paid, or placed to pay on delivery.
const counted = "orders.payment_status IN ('paid', 'unpaid')";

export async function listOwnerProducts(ownerId: string): Promise<OwnerProduct[]> {
  const result = await getDb().query<{
    id: string; name: string; description: string; owner_price: number; price: number; stock: number; images: string[];
    owner_active: boolean; hidden_by_admin: boolean; approved_at: Date | null; review_note: string | null; sold: number;
  }>(
    `SELECT products.id::text, products.name, products.description, products.owner_price::float8 AS owner_price,
            products.price::float8 AS price, products.stock_quantity::float8 AS stock, ${images} AS images,
            products.owner_active, products.hidden_by_admin, products.approved_at, products.review_note,
            COALESCE((SELECT sum(sales.quantity) FROM shop_sales sales JOIN orders ON orders.id = sales.order_id
                       WHERE sales.product_id = products.id AND ${counted}), 0)::float8 AS sold
       FROM products WHERE owner_id = $1 AND removed_at IS NULL ORDER BY created_at DESC`,
    [ownerId],
  );
  return result.rows.map((row) => ({
    id: row.id, name: row.name, description: row.description, price: Number(row.owner_price), customerPrice: Number(row.price),
    stock: Number(row.stock), images: row.images, isActive: row.owner_active, hiddenByAdmin: row.hidden_by_admin,
    review: reviewOf(row), reviewNote: row.review_note, sold: Number(row.sold),
  }));
}

/** Adds a product, or changes the owner's own one. Says what is wrong, or "". */
export async function saveOwnerProduct(ownerId: string, categoryId: string, input: ShopProductInput, id?: string): Promise<string> {
  // Photos sent back are ours already; new ones go to cloud storage (when it is set up).
  if (input.images.some((image) => !image.startsWith("data:") && !isPublicFileUrl(image))) return "Add your photos again.";
  const product = { ...input, images: await storePhotos(input.images, "products") };
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    // Customers see the owner's own price; Mesbo's charge is added once on the whole bag.
    const price = product.price;
    let productId = id;
    let submitted = true;
    if (!productId) {
      const created = await client.query<{ id: string }>(
        `INSERT INTO products (category_id, name, description, price, owner_price, stock_quantity, owner_id, owner_active, approved_at, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, false) RETURNING id::text`,
        [categoryId, product.name, product.description, price, product.price, product.stock, ownerId, product.isActive],
      );
      productId = created.rows[0].id;
    } else {
      const current = await client.query<{ name: string; description: string; owner_price: number; images: string[] }>(
        `SELECT name, description, owner_price::float8 AS owner_price, ${images} AS images
           FROM products WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL FOR UPDATE`,
        [productId, ownerId],
      );
      const row = current.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return "This product no longer exists.";
      }
      // Stock and showing it are the owner's to change; anything customers read is checked again.
      submitted = row.name !== product.name || row.description !== product.description || Number(row.owner_price) !== product.price
        || JSON.stringify(row.images) !== JSON.stringify(product.images);
      await client.query(
        `UPDATE products SET name = $3, description = $4, owner_price = $5, price = $6, stock_quantity = $7, owner_active = $8,
                updated_at = CASE WHEN $9 THEN now() ELSE updated_at END,
                approved_at = CASE WHEN $9 THEN NULL ELSE approved_at END,
                review_note = CASE WHEN $9 THEN NULL ELSE review_note END
          WHERE id = $1 AND owner_id = $2`,
        [productId, ownerId, product.name, product.description, product.price, price, product.stock, product.isActive, submitted],
      );
    }
    if (submitted) {
      await client.query("DELETE FROM product_images WHERE product_id = $1", [productId]);
      for (const [position, image] of product.images.entries()) {
        await client.query(
          "INSERT INTO product_images (product_id, image_url, position, is_primary) VALUES ($1, $2, $3, $4)",
          [productId, image, position, position === 0],
        );
      }
      await client.query(
        `INSERT INTO user_notifications (recipient_role, event_type, message)
         SELECT 'admin', 'product_submitted', business_name || $2 FROM shop_owner_profiles WHERE user_id = $1`,
        [ownerId, ` ${id ? "changed" : "added"} "${product.name}". Approve it in Admin → Shop owners.`],
      );
    }
    await syncShown(client, ownerId, productId);
    await client.query("COMMIT");
    return "";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Stock or showing it: no check by Mesbo needed. */
export async function updateOwnerProduct(ownerId: string, id: string, change: { stock?: number; isActive?: boolean }): Promise<boolean> {
  const result = await getDb().query(
    `UPDATE products SET stock_quantity = COALESCE($3, stock_quantity), owner_active = COALESCE($4, owner_active)
      WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL`,
    [id, ownerId, change.stock ?? null, change.isActive ?? null],
  );
  if (!result.rowCount) return false;
  await syncShown(getDb(), ownerId, id);
  return true;
}

/** Takes a product out of the shop. Orders keep their own copy. */
export async function removeOwnerProduct(ownerId: string, id: string): Promise<boolean> {
  const result = await getDb().query(
    "UPDATE products SET removed_at = now(), is_active = false WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL",
    [id, ownerId],
  );
  return Boolean(result.rowCount);
}

/** Products waiting for the admin's approval, oldest first. */
export async function listShopProductsForReview(): Promise<ShopProductForReview[]> {
  const result = await getDb().query<{
    id: string; name: string; description: string; owner_price: number; price: number; stock: number; images: string[];
    business_name: string; owner_name: string; owner_phone: string | null; category: string; was_approved: boolean; updated_at: Date;
    documents_status: string;
  }>(
    `SELECT products.id::text, products.name, products.description, products.owner_price::float8 AS owner_price,
            products.price::float8 AS price, products.stock_quantity::float8 AS stock, ${images} AS images,
            owners.business_name, users.display_name AS owner_name, profiles.phone_e164 AS owner_phone,
            categories.name AS category, products.was_approved, products.updated_at, owners.documents_status
       FROM products
       JOIN shop_owner_profiles owners ON owners.user_id = products.owner_id
       JOIN app_users users ON users.id = products.owner_id
       LEFT JOIN customer_profiles profiles ON profiles.user_id = products.owner_id
       JOIN categories ON categories.id = products.category_id
      WHERE products.removed_at IS NULL AND products.approved_at IS NULL AND products.review_note IS NULL AND owners.active
      ORDER BY products.updated_at`,
  );
  return result.rows.map((row) => ({
    id: row.id, name: row.name, description: row.description, price: Number(row.owner_price), customerPrice: Number(row.price),
    stock: Number(row.stock), images: row.images, businessName: row.business_name, ownerName: row.owner_name,
    ownerPhone: row.owner_phone || "", category: row.category, changed: row.was_approved, updatedAt: row.updated_at.toISOString(),
    papersOk: row.documents_status === "approved",
  }));
}

/**
 * Approves a product, or sends it back with a reason. Only the version the admin looked at:
 * "changed" when the owner changed it since, "missing" when it is gone.
 */
export async function reviewShopProduct(id: string, version: Date, answer: { approve: true } | { note: string }): Promise<"" | "changed" | "missing"> {
  const approve = "approve" in answer;
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ owner_id: string; name: string; price: number }>(
      `UPDATE products SET approved_at = CASE WHEN $3 THEN now() END, review_note = $4, was_approved = was_approved OR $3
        WHERE id = $1 AND owner_id IS NOT NULL AND removed_at IS NULL AND date_trunc('milliseconds', updated_at) = $2
        RETURNING owner_id::text, name, price::float8`,
      [id, version, approve, approve ? null : answer.note],
    );
    const product = result.rows[0];
    if (!product) {
      await client.query("ROLLBACK");
      const exists = await getDb().query("SELECT 1 FROM products WHERE id = $1 AND owner_id IS NOT NULL AND removed_at IS NULL", [id]);
      return exists.rowCount ? "changed" : "missing";
    }
    await syncShown(client, product.owner_id, id);
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'product_reviewed', $2)",
      [product.owner_id, approve
        ? `"${product.name}" is approved: customers can buy it now for ${formatPrice(product.price)}.`
        : `"${product.name}" isn't approved yet: ${"note" in answer ? answer.note : ""} Change it and save, and Mesbo looks again.`],
    );
    await client.query("COMMIT");
    return "";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Keeps what each shop owner earns from an order: every product of theirs in it, on its own or in a package.
 * chargeShare: Mesbo's service charge on the bag as a share of its products' total (0.06 = 6%); each
 * sale's customer price carries its part, so Mesbo's part of every sale still shows in Admin.
 */
export async function recordShopSales(client: PoolClient, orderId: string, quantities: Map<string, number>, chargeShare = 0) {
  if (!quantities.size) return;
  const ids = [...quantities.keys()];
  const owned = await client.query<{ id: string; owner_id: string; name: string; owner_price: number; price: number }>(
    `SELECT id::text, owner_id::text, name, owner_price::float8 AS owner_price, price::float8 AS price
       FROM products WHERE id = ANY($1::uuid[]) AND owner_id IS NOT NULL`,
    [ids],
  );
  for (const product of owned.rows) {
    await client.query(
      `INSERT INTO shop_sales (order_id, product_id, owner_id, product_name, quantity, owner_price, customer_price)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [orderId, product.id, product.owner_id, product.name, quantities.get(product.id), product.owner_price,
        Math.round(product.owner_price * (1 + chargeShare) * 100) / 100],
    );
  }
}

/** Tells each shop owner what they sold, once the order counts (paid, or to pay on delivery). */
export async function addShopSaleNotifications(client: PoolClient, orderId: string) {
  await client.query(
    `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
     SELECT sales.owner_id, $1, 'shop_sale',
            'New sale (' || orders.order_number || '): ' ||
            string_agg(rtrim(rtrim(sales.quantity::text, '0'), '.') || ' × ' || sales.product_name, ', ' ORDER BY sales.product_name) ||
            '. You earn ETB ' || to_char(sum(sales.quantity * sales.owner_price), 'FM999,999,990.00') || ' once it is delivered.'
       FROM shop_sales sales JOIN orders ON orders.id = sales.order_id
      WHERE sales.order_id = $1
      GROUP BY sales.owner_id, orders.order_number`,
    [orderId],
  );
  // What this order sold out: the owner adds stock, and the admin knows.
  const soldOut = await client.query<{ owner_id: string; name: string; business_name: string }>(
    `SELECT DISTINCT products.owner_id::text, products.name, shops.business_name
       FROM shop_sales sales JOIN products ON products.id = sales.product_id
       JOIN shop_owner_profiles shops ON shops.user_id = products.owner_id
      WHERE sales.order_id = $1 AND products.stock_quantity <= 0 AND products.removed_at IS NULL`,
    [orderId],
  );
  for (const row of soldOut.rows) {
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'product_sold_out', $2)",
      [row.owner_id, `${row.name} is sold out. Add stock in My shop → Products so customers can buy it again.`],
    );
    await client.query(
      "INSERT INTO user_notifications (recipient_role, event_type, message) VALUES ('admin', 'shop_sold_out', $1)",
      [`${row.business_name}'s ${row.name} is sold out.`],
    );
  }
}

/** A shop owner's money: see withdrawals.ts. */
export const loadShopBalance = (ownerId: string, db: Db = getDb()) => loadBalance(ownerId, "shop", db);

export async function loadShopDashboard(owner: { ownerId: string; businessName: string; category: string }): Promise<ShopDashboard> {
  const db = getDb();
  const local = "(sales.created_at AT TIME ZONE 'Africa/Addis_Ababa')";
  const today = "(now() AT TIME ZONE 'Africa/Addis_Ababa')::date";
  const from = `FROM shop_sales sales JOIN orders ON orders.id = sales.order_id WHERE sales.owner_id = $1 AND ${counted}`;
  const [totals, days, products, weekdays, hours, fees, balance] = await Promise.all([
    db.query<ShopDashboard["totals"]>(
      `SELECT COALESCE(sum(sales.quantity * sales.owner_price) FILTER (WHERE ${local}::date = ${today}), 0)::float8 AS today,
              COALESCE(sum(sales.quantity * sales.owner_price) FILTER (WHERE ${local}::date > ${today} - 7), 0)::float8 AS week,
              COALESCE(sum(sales.quantity * sales.owner_price) FILTER (WHERE ${local}::date > ${today} - 30), 0)::float8 AS month,
              COALESCE(sum(sales.quantity * sales.owner_price), 0)::float8 AS "all",
              COALESCE(sum(sales.quantity), 0)::float8 AS items, count(DISTINCT sales.order_id)::int AS orders
         ${from}`,
      [owner.ownerId],
    ),
    db.query<{ date: string; amount: number; items: number }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS date,
              COALESCE(sum(sales.quantity * sales.owner_price), 0)::float8 AS amount, COALESCE(sum(sales.quantity), 0)::float8 AS items
         FROM generate_series(${today} - 29, ${today}, interval '1 day') AS day
         LEFT JOIN (SELECT sales.* ${from}) sales ON ${local}::date = day::date
        GROUP BY day ORDER BY day`,
      [owner.ownerId],
    ),
    db.query<{ id: string; name: string; image: string | null; items: number; amount: number; last_sold: Date | null; stock: number }>(
      `SELECT products.id::text, products.name,
              (SELECT image_url FROM product_images WHERE product_id = products.id AND color_option_id IS NULL ORDER BY position LIMIT 1) AS image,
              COALESCE(sum(sales.quantity), 0)::float8 AS items, COALESCE(sum(sales.quantity * sales.owner_price), 0)::float8 AS amount,
              max(sales.created_at) AS last_sold, products.stock_quantity::float8 AS stock
         FROM products
         LEFT JOIN (SELECT sales.* ${from}) sales ON sales.product_id = products.id
        WHERE products.owner_id = $1 AND (products.removed_at IS NULL OR sales.id IS NOT NULL)
        GROUP BY products.id ORDER BY amount DESC, items DESC, products.name`,
      [owner.ownerId],
    ),
    db.query<{ day: number; amount: number; items: number }>(
      `SELECT extract(dow FROM ${local})::int AS day, sum(sales.quantity * sales.owner_price)::float8 AS amount, sum(sales.quantity)::float8 AS items
         ${from} GROUP BY 1`,
      [owner.ownerId],
    ),
    db.query<{ hour: number; amount: number; items: number }>(
      `SELECT extract(hour FROM ${local})::int AS hour, sum(sales.quantity * sales.owner_price)::float8 AS amount, sum(sales.quantity)::float8 AS items
         ${from} GROUP BY 1`,
      [owner.ownerId],
    ),
    loadShopFees(db),
    loadShopBalance(owner.ownerId, db),
  ]);
  const byDay = new Map(weekdays.rows.map((row) => [row.day, row]));
  const byHour = new Map(hours.rows.map((row) => [row.hour, row]));
  return {
    businessName: owner.businessName, category: owner.category, fees, balance,
    totals: totals.rows[0],
    days: days.rows,
    products: products.rows.map((row) => ({
      id: row.id, name: row.name, image: row.image || "", items: row.items, amount: row.amount,
      lastSold: row.last_sold ? row.last_sold.toISOString() : null, stock: row.stock,
    })),
    weekdays: Array.from({ length: 7 }, (_, day) => ({ day, amount: byDay.get(day)?.amount ?? 0, items: byDay.get(day)?.items ?? 0 })),
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, amount: byHour.get(hour)?.amount ?? 0, items: byHour.get(hour)?.items ?? 0 })),
  };
}

