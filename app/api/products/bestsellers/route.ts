import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadActiveSale } from "../../../lib/server/holidaySale";
import { mapProductForShop, productSelectQuery } from "../../../lib/server/products";

// The shop's best sellers, for the home page picture. Ranked by how many were sold
// recently (paid or pay-on-delivery orders): the last 30 days, or 90 days, or all
// time when there are too few sales yet; topped up with the newest gifts. Only
// products on sale and in stock. Sales counts are not shared, only the order.

const WANTED = 4;
const PERIODS = [30, 90, null] as const;

export async function GET() {
  const db = getDb();
  try {
    await ensureSchema();
    const chosen: string[] = [];
    let period: "30" | "90" | "all" | "new" = "new";
    for (const days of PERIODS) {
      const ranked = await db.query<{ id: string }>(
        `SELECT items.product_id::text AS id
           FROM order_items items
           JOIN orders ON orders.id = items.order_id
           JOIN products ON products.id = items.product_id
          WHERE orders.payment_status IN ('paid', 'unpaid')
            AND products.is_active AND products.stock_quantity > 0
            AND ($1::int IS NULL OR orders.placed_at >= now() - make_interval(days => $1::int))
          GROUP BY items.product_id
          ORDER BY sum(CASE WHEN items.sale_unit = 'kg' THEN 1 ELSE items.quantity END) DESC, max(orders.placed_at) DESC
          LIMIT $2`,
        [days, WANTED],
      );
      if (ranked.rows.length) {
        chosen.splice(0, chosen.length, ...ranked.rows.map((row) => row.id));
        period = days === null ? "all" : (String(days) as "30" | "90");
      }
      if (chosen.length >= WANTED) break;
    }
    const bestSellerCount = chosen.length;
    if (chosen.length < WANTED) {
      const newest = await db.query<{ id: string }>(
        `SELECT id::text FROM products
          WHERE is_active AND stock_quantity > 0 AND NOT (id::text = ANY($1::text[]))
          ORDER BY created_at DESC LIMIT $2`,
        [chosen, WANTED - chosen.length],
      );
      chosen.push(...newest.rows.map((row) => row.id));
    }
    if (!chosen.length) return NextResponse.json({ period, products: [] });

    const result = await db.query(`${productSelectQuery} WHERE p.id = ANY($1::uuid[]) AND p.is_active = true`, [chosen]);
    const sale = await loadActiveSale();
    const byId = new Map(result.rows.map((row) => {
      const product = mapProductForShop(row as Record<string, unknown>, sale);
      return [product.id, product];
    }));
    const products = chosen
      .map((id, index) => {
        const product = byId.get(id);
        return product ? { ...product, bestSeller: index < bestSellerCount } : null;
      })
      .filter((product) => product !== null);
    return NextResponse.json({ period, products }, {
      // Shared by every visitor, but only briefly: a holiday sale changes the prices.
      headers: { "Cache-Control": "public, max-age=30" },
    });
  } catch (error) {
    console.error("[mesbo] Loading best sellers failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Best sellers couldn't be loaded." }, { status: 500 });
  }
}
