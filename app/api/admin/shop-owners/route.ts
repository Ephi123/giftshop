import type { PoolClient } from "pg";
import { NextResponse } from "next/server";
import { notifyUser } from "../../../lib/server/notify";
import { isUuid } from "../../../lib/services";
import { shopLimits } from "../../../lib/shopOwners";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf, guardCity } from "../../../lib/server/adminCities";
import { createShopOwnerAccount } from "../../../lib/server/accounts";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { syncShown } from "../../../lib/server/shopOwners";
import { ownerRatings } from "../../../lib/server/trust";

// Admin → Shop owners: their accounts, the kind of product each sells, their products and money.

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

const readBody = async (request: Request) => {
  const body: unknown = await request.json().catch(() => null);
  return (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
};

function checkShop(body: Record<string, unknown>): { businessName: string; category: string } | { error: string } {
  const businessName = words(body.businessName);
  const category = words(body.category);
  if (businessName.length < shopLimits.businessName.min || businessName.length > shopLimits.businessName.max) return { error: "Enter the business name (2–80 characters)." };
  if (category.length < 2 || category.length > 40) return { error: "Choose or type the kind of product (2–40 characters)." };
  return { businessName, category };
}

/** The shop category with this name, made if it is new. */
async function categoryId(db: PoolClient | ReturnType<typeof getDb>, name: string): Promise<string> {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `kind-${Date.now()}`;
  const found = await db.query<{ id: string }>(
    "SELECT id::text FROM categories WHERE lower(name) = lower($1) OR slug = $2 ORDER BY lower(name) = lower($1) DESC LIMIT 1",
    [name, slug],
  );
  if (found.rows[0]) return found.rows[0].id;
  const created = await db.query<{ id: string }>(
    "INSERT INTO categories (name, slug) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id::text",
    [name, slug],
  );
  return created.rows[0].id;
}

export async function GET() {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  const cities = cityLimitOf(access.session);
  try {
    await ensureSchema();
    const db = getDb();
    const [owners, categories] = await Promise.all([
      db.query(
        `SELECT owners.user_id::text AS id, owners.city_id::text AS "cityId", owners.business_name AS "businessName", owners.page_id::text AS "pageId", (owners.page_about <> '' OR owners.page_photo IS NOT NULL OR owners.page_cover IS NOT NULL) AS "pageFilled", categories.name AS category, owners.active,
                owners.off_reason AS "offReason", owners.documents_status AS "documentsStatus", owners.policy_version AS "policyVersion", owners.policy_agreed_at AS "policyAgreedAt", owners.documents_note AS "documentsNote",
                COALESCE((SELECT json_agg(json_build_object('kind', kind, 'contentType', content_type, 'fileName', file_name,
                    'sizeBytes', size_bytes, 'uploadedAt', uploaded_at, 'ai', ai_check, 'aiCheckedAt', ai_checked_at) ORDER BY kind)
                  FROM owner_documents WHERE owner_id = owners.user_id), '[]') AS documents,
                (SELECT count(*) FROM owner_reports WHERE owner_id = owners.user_id)::int AS reports,
                (SELECT count(*) FROM owner_reports WHERE owner_id = owners.user_id AND status = 'open')::int AS "openReports",
                users.display_name AS name, profiles.phone_e164 AS phone, profiles.email,
                COALESCE((SELECT json_agg(json_build_object(
                    'id', products.id, 'name', products.name, 'price', products.owner_price::float8, 'customerPrice', products.price::float8,
                    'stock', products.stock_quantity::float8, 'isActive', products.owner_active, 'hidden', products.hidden_by_admin,
                    'review', CASE WHEN products.approved_at IS NOT NULL THEN 'approved' WHEN products.review_note IS NOT NULL THEN 'not-approved' ELSE 'waiting' END,
                    'reviewNote', products.review_note,
                    'image', (SELECT image_url FROM product_images WHERE product_id = products.id AND color_option_id IS NULL ORDER BY position LIMIT 1)
                  ) ORDER BY products.created_at DESC) FROM products
                  WHERE products.owner_id = owners.user_id AND products.removed_at IS NULL), '[]') AS products,
                COALESCE((SELECT sum(sales.quantity * sales.owner_price) FROM shop_sales sales JOIN orders ON orders.id = sales.order_id
                           WHERE sales.owner_id = owners.user_id AND orders.payment_status IN ('paid', 'unpaid')), 0)::float8 AS earned,
                COALESCE((SELECT sum(sales.quantity * (sales.customer_price - sales.owner_price)) FROM shop_sales sales JOIN orders ON orders.id = sales.order_id
                           WHERE sales.owner_id = owners.user_id AND orders.payment_status IN ('paid', 'unpaid')), 0)::float8 AS "mesboEarned",
                COALESCE((SELECT sum(sales.quantity * sales.owner_price) FROM shop_sales sales JOIN orders ON orders.id = sales.order_id
                           WHERE sales.owner_id = owners.user_id AND orders.payment_status IN ('paid', 'unpaid') AND orders.status = 'delivered'), 0)::float8
                  - COALESCE((SELECT sum(amount) FROM shop_withdrawals WHERE owner_id = owners.user_id AND kind = 'shop' AND status IN ('paid', 'requested')), 0)::float8 AS available,
                COALESCE((SELECT sum(amount) FROM shop_withdrawals WHERE owner_id = owners.user_id AND kind = 'shop' AND status = 'paid'), 0)::float8 AS withdrawn
           FROM shop_owner_profiles owners
           JOIN app_users users ON users.id = owners.user_id
           JOIN categories ON categories.id = owners.category_id
           LEFT JOIN customer_profiles profiles ON profiles.user_id = owners.user_id
          ${cities ? "WHERE owners.city_id = ANY($1::uuid[])" : ""}
          ORDER BY owners.created_at DESC`,
        cities ? [cities] : [],
      ),
      db.query<{ name: string }>("SELECT name FROM categories ORDER BY name"),
    ]);
    const rated = await Promise.all(owners.rows.map((owner) => ownerRatings(owner.id, { withHidden: true, limit: 20 })));
    return NextResponse.json(
      { owners: owners.rows.map((owner, index) => ({ ...owner, ...rated[index] })), categories: categories.rows.map((row) => row.name) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[mesbo] Shop owners could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Shop owners could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  const body = await readBody(request);
  const shop = checkShop(body);
  if ("error" in shop) return NextResponse.json({ error: shop.error }, { status: 400 });
  if (typeof body.name !== "string" || typeof body.email !== "string" || typeof body.phone !== "string" || typeof body.password !== "string") {
    return NextResponse.json({ error: "Name, email, phone, and a temporary password are required." }, { status: 400 });
  }
  try {
    await ensureSchema();
    const id = await categoryId(getDb(), shop.category);
    const account = await createShopOwnerAccount(body.name, body.email, body.phone, body.password, { businessName: shop.businessName, categoryId: id });
    return NextResponse.json({ created: true, account }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/^(Enter |Choose |Use a different)/.test(message)) return NextResponse.json({ error: message }, { status: 400 });
    if (message.startsWith("An account already uses")) return NextResponse.json({ error: message }, { status: 409 });
    console.error("[mesbo] Shop owner could not be created:", message);
    return NextResponse.json({ error: "The shop owner account could not be created." }, { status: 500 });
  }
}

/** Turns a shop owner on or off (their products with them), or changes the business and kind of product. */
export async function PATCH(request: Request) {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  const body = await readBody(request);
  if (!isUuid(body.id)) return NextResponse.json({ error: "Shop owner not found." }, { status: 404 });
  const outside = await guardCity(access.session, "shopOwner", body.id);
  if (outside) return outside;
  const client = await getDb().connect();
  try {
    await ensureSchema();
    await client.query("BEGIN");
    let result;
    if (typeof body.active === "boolean") {
      result = await client.query("UPDATE shop_owner_profiles SET active = $2, off_reason = CASE WHEN $2 THEN NULL ELSE off_reason END WHERE user_id = $1", [body.id, body.active]);
      if (result.rowCount) {
        await notifyUser(body.id, "account_status", body.active
          ? "Mesob turned your shop back on. Your approved products are on sale again."
          : "Mesob turned your shop off. Your products are off the shop until Mesob turns it back on. Contact Mesob to ask why.", client);
      }
    } else {
      const shop = checkShop(body);
      if ("error" in shop) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: shop.error }, { status: 400 });
      }
      const id = await categoryId(client, shop.category);
      result = await client.query("UPDATE shop_owner_profiles SET business_name = $2, category_id = $3 WHERE user_id = $1", [body.id, shop.businessName, id]);
      // Their products move to the new kind with them.
      if (result.rowCount) {
        await client.query("UPDATE products SET category_id = $2 WHERE owner_id = $1", [body.id, id]);
        await notifyUser(body.id, "owner_updated", `Mesob updated your shop: ${shop.businessName}, selling ${shop.category}.`, client);
      }
    }
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Shop owner not found." }, { status: 404 });
    }
    await syncShown(client, body.id);
    await client.query("COMMIT");
    return NextResponse.json({ updated: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Shop owner could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The shop owner could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}
