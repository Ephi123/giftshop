import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadBalance } from "../../../lib/server/withdrawals";
import type { OwnerSales, OwnerSalesKind, OwnerSalesRange } from "../../../lib/ownerSales";

// Admin → Sales → Owners' sales: every sale of every shop owner and service owner, what the
// customer paid, the owner's part and Mesob's part, and each owner's balance right now. A sale is
// an order that was paid or placed to pay on delivery, as everywhere else. Days are Addis Ababa days.

const ZONE = "Africa/Addis_Ababa";
const ranges: OwnerSalesRange[] = ["7", "30", "90", "365", "all"];

// One row per thing sold: a shop product line, or a service booking.
const SALES_SQL = `
  SELECT 'shop' AS kind, sales.id::text, orders.order_number AS "orderNumber", orders.placed_at AS at,
         sales.owner_id::text AS "ownerId", shops.business_name AS "ownerName", sales.product_name AS item,
         sales.quantity::float8 AS quantity, (sales.quantity * sales.customer_price)::float8 AS "customerPaid",
         (sales.quantity * sales.owner_price)::float8 AS "ownerGets", orders.status::text AS state
    FROM shop_sales sales JOIN orders ON orders.id = sales.order_id
    LEFT JOIN shop_owner_profiles shops ON shops.user_id = sales.owner_id
   WHERE orders.payment_status IN ('paid', 'unpaid')
  UNION ALL
  SELECT 'service', booked.id::text, orders.order_number, orders.placed_at,
         booked.owner_id::text, booked.business_name, booked.service_name,
         1, booked.price::float8, COALESCE(booked.owner_price, booked.price)::float8, booked.status
    FROM service_bookings booked JOIN orders ON orders.id = booked.order_id
   WHERE orders.payment_status IN ('paid', 'unpaid')`;

const cents = (value: number) => Math.round(value * 100) / 100;

export async function GET(request: Request) {
  const access = await requireAdmin("sales");
  if (!access.ok) return access.response;
  const params = new URL(request.url).searchParams;
  const askedRange = params.get("range") || "30";
  const range: OwnerSalesRange = (ranges as string[]).includes(askedRange) ? askedRange as OwnerSalesRange : "30";
  const askedKind = params.get("kind");
  const kind: OwnerSalesKind = askedKind === "shop" || askedKind === "service" ? askedKind : "all";

  try {
    await ensureSchema();
    const db = getDb();
    const since = range === "all" ? null : Number(range);
    const where = `($1::int IS NULL OR (at AT TIME ZONE '${ZONE}')::date > (now() AT TIME ZONE '${ZONE}')::date - $1::int)
                   AND ($2::text = 'all' OR kind = $2::text)`;
    const [sales, owners] = await Promise.all([
      db.query<OwnerSales["sales"][number] & { at: Date }>(
        `SELECT * FROM (${SALES_SQL}) sold WHERE ${where} ORDER BY at DESC, item LIMIT 300`, [since, kind],
      ),
      // Every owner, sold or not, with their sales in the range.
      db.query<{ kind: "shop" | "service"; id: string; name: string; active: boolean; sales: number; customerPaid: number; ownerGets: number }>(
        `WITH sold AS (SELECT * FROM (${SALES_SQL}) sold WHERE ${where}),
              owners AS (
                SELECT 'shop' AS kind, user_id, business_name, active FROM shop_owner_profiles
                UNION ALL SELECT 'service', user_id, business_name, active FROM service_owner_profiles)
         SELECT owners.kind, owners.user_id::text AS id, owners.business_name AS name, owners.active,
                count(sold.id)::int AS sales, COALESCE(sum(sold."customerPaid"), 0)::float8 AS "customerPaid",
                COALESCE(sum(sold."ownerGets"), 0)::float8 AS "ownerGets"
           FROM owners LEFT JOIN sold ON sold."ownerId" = owners.user_id::text AND sold.kind = owners.kind
          WHERE $2::text = 'all' OR owners.kind = $2::text
          GROUP BY 1, 2, 3, 4
          ORDER BY 6 DESC, 3`,
        [since, kind],
      ),
    ]);
    const totals = await db.query<{ kind: "shop" | "service"; sales: number; customerPaid: number; ownerGets: number }>(
      `SELECT kind, count(*)::int AS sales, sum("customerPaid")::float8 AS "customerPaid", sum("ownerGets")::float8 AS "ownerGets"
         FROM (${SALES_SQL}) sold WHERE ${where} GROUP BY kind`,
      [since, kind],
    );

    const ownerRows: OwnerSales["owners"] = [];
    for (const owner of owners.rows) {
      const balance = await loadBalance(owner.id, owner.kind, db);
      ownerRows.push({
        ...owner,
        customerPaid: cents(owner.customerPaid), ownerGets: cents(owner.ownerGets), mesbo: cents(owner.customerPaid - owner.ownerGets),
        balance: balance.balance, waiting: balance.requested, sent: balance.withdrawn, onTheWay: balance.pending,
      });
    }
    const empty = { sales: 0, customerPaid: 0, ownerGets: 0, mesbo: 0 };
    const sum = { shop: { ...empty }, service: { ...empty } };
    for (const row of totals.rows) {
      sum[row.kind] = { sales: row.sales, customerPaid: cents(row.customerPaid), ownerGets: cents(row.ownerGets), mesbo: cents(row.customerPaid - row.ownerGets) };
    }
    const result: OwnerSales = {
      range, kind, totals: sum,
      owners: ownerRows,
      sales: sales.rows.map((row) => ({
        ...row, at: row.at.toISOString(),
        customerPaid: cents(row.customerPaid), ownerGets: cents(row.ownerGets), mesbo: cents(row.customerPaid - row.ownerGets),
      })),
      more: (sales.rowCount ?? 0) >= 300,
    };
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Owners' sales could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Owners' sales could not be loaded." }, { status: 500 });
  }
}
