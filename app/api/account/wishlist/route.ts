import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";

// The signed-in customer's saved products (♡), newest first. POST saves or un-saves some at once,
// e.g. the ones saved before signing in.

const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const LIMIT = 200;

export async function GET() {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  await ensureSchema();
  const result = await getDb().query<{ product_id: string }>(
    "SELECT product_id::text FROM customer_wishlist WHERE user_id = $1 ORDER BY created_at DESC", [access.session.user.id]);
  return NextResponse.json({ ids: result.rows.map((row) => row.product_id) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const body = (await request.json().catch(() => null)) as { productIds?: unknown; saved?: unknown } | null;
  const ids = Array.isArray(body?.productIds) ? [...new Set(body.productIds.filter(isUuid))].slice(0, LIMIT) : [];
  if (!ids.length || typeof body?.saved !== "boolean") return NextResponse.json({ error: "Choose a product." }, { status: 400 });
  await ensureSchema();
  const db = getDb();
  const user = access.session.user.id;
  if (body.saved) {
    const count = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM customer_wishlist WHERE user_id = $1", [user]);
    if ((count.rows[0]?.n ?? 0) + ids.length > LIMIT) return NextResponse.json({ error: `You can save up to ${LIMIT} products.` }, { status: 409 });
    // Only products that exist; a deleted one is skipped.
    await db.query(
      `INSERT INTO customer_wishlist (user_id, product_id)
       SELECT $1, products.id FROM products WHERE products.id = ANY($2::uuid[])
       ON CONFLICT DO NOTHING`,
      [user, ids],
    );
  } else {
    await db.query("DELETE FROM customer_wishlist WHERE user_id = $1 AND product_id = ANY($2::uuid[])", [user, ids]);
  }
  return NextResponse.json({ saved: body.saved, ids });
}
