import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { analyticsRanges, type AnalyticsRange, type SalesAnalytics, type SalesPoint } from "../../../lib/analytics";
import { HOLIDAY_WINDOW_DAYS, holidaysInYear, type HolidayKey } from "../../../lib/holidays";
import { salesAudience } from "../../../lib/server/salesAudience";
import { measuredUnits } from "../../../lib/units";

const ITEMS = `CASE WHEN items.sale_unit IN (${measuredUnits.map((unit) => `'${unit}'`).join(", ")}) THEN 1 ELSE items.quantity END`;

// Admin → Sales. A sale is an order that was paid, or placed to pay on delivery;
// orders still waiting for payment or abandoned are left out. Days are Addis Ababa
// days. Money is in birr (item prices are always birr).

const ZONE = "Africa/Addis_Ababa";
const DAY_MS = 86_400_000;

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const mondayOf = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((day + 6) % 7));
};

export async function GET(request: Request) {
  const access = await requireAdmin("sales");
  if (!access.ok) return access.response;
  const asked = new URL(request.url).searchParams.get("range") || "30";
  const range: AnalyticsRange = (analyticsRanges as readonly string[]).includes(asked) ? (asked as AnalyticsRange) : "30";

  await ensureSchema();
  const db = getDb();
  try {
    const [today, daily, soldOut] = await Promise.all([
      db.query<{ today: string }>(`SELECT (now() AT TIME ZONE '${ZONE}')::date::text AS today`),
      db.query<{ day: string; items: string; orders: string; revenue: string }>(
        `SELECT (orders.placed_at AT TIME ZONE '${ZONE}')::date::text AS day,
                sum(${ITEMS})::text AS items, count(DISTINCT orders.id)::text AS orders,
                sum(items.quantity * items.unit_price)::text AS revenue
           FROM orders JOIN order_items items ON items.order_id = orders.id
          WHERE orders.payment_status IN ('paid', 'unpaid')
          GROUP BY 1 ORDER BY 1`,
      ),
      db.query<{ name: string }>(
        "SELECT name FROM products WHERE is_active AND stock_quantity = 0 ORDER BY updated_at DESC",
      ),
    ]);
    const to = today.rows[0].today;
    const days = new Map<string, SalesPoint>(daily.rows.map((row) => [row.day, {
      date: row.day, items: Number(row.items), orders: Number(row.orders), revenue: Number(row.revenue),
    }]));
    const firstSale = daily.rows[0]?.day ?? to;
    const from = range === "all" ? (firstSale < to ? firstSale : to) : addDays(to, -(Number(range) - 1));
    // Daily bars up to about three months; weekly beyond that, so bars stay readable.
    const granularity = daysBetween(from, to) < 92 ? "day" : "week";

    // The chart: every day (or week) in the range, zero when nothing sold.
    const buckets = new Map<string, SalesPoint>();
    for (let date = granularity === "week" ? mondayOf(from) : from; date <= to; date = addDays(date, granularity === "week" ? 7 : 1)) {
      buckets.set(date, { date, items: 0, orders: 0, revenue: 0 });
    }
    const totals = { items: 0, orders: 0, revenue: 0 };
    for (const point of days.values()) {
      if (point.date < from || point.date > to) continue;
      const bucket = buckets.get(granularity === "week" ? mondayOf(point.date) : point.date);
      if (!bucket) continue;
      bucket.items += point.items;
      bucket.orders += point.orders;
      bucket.revenue += point.revenue;
      totals.items += point.items;
      totals.orders += point.orders;
      totals.revenue += point.revenue;
    }

    const categories = await db.query<{ name: string; items: string; revenue: string }>(
      `SELECT CASE WHEN items.is_service THEN 'Services' WHEN items.package_contents IS NOT NULL THEN 'Packages' ELSE COALESCE(categories.name, 'Removed products') END AS name,
              sum(${ITEMS})::text AS items, sum(items.quantity * items.unit_price)::text AS revenue
         FROM orders
         JOIN order_items items ON items.order_id = orders.id
         LEFT JOIN products ON products.id = items.product_id
         LEFT JOIN categories ON categories.id = products.category_id
        WHERE orders.payment_status IN ('paid', 'unpaid')
          AND (orders.placed_at AT TIME ZONE '${ZONE}')::date BETWEEN $1::date AND $2::date
        GROUP BY 1 ORDER BY sum(${ITEMS}) DESC, 1`,
      [from, to],
    );

    // Holidays, all time: the week up to each holiday since the first sale.
    const sellingDays = daily.rows.length ? daysBetween(firstSale, to) + 1 : 0;
    const allItems = daily.rows.reduce((sum, row) => sum + Number(row.items), 0);
    const perDay = sellingDays ? allItems / sellingDays : 0;
    const byHoliday = new Map<HolidayKey, SalesAnalytics["holidays"][number]>();
    const firstYear = Number(firstSale.slice(0, 4));
    const lastYear = Number(to.slice(0, 4));
    for (let year = firstYear; year <= lastYear && sellingDays; year++) {
      for (const holiday of holidaysInYear(year)) {
        const start = addDays(holiday.date, -(HOLIDAY_WINDOW_DAYS - 1));
        // Only weeks the shop was open for, and only ones that have happened.
        if (start < firstSale || holiday.date > to) continue;
        let items = 0, orders = 0, revenue = 0;
        for (let date = start; date <= holiday.date; date = addDays(date, 1)) {
          const point = days.get(date);
          if (point) { items += point.items; orders += point.orders; revenue += point.revenue; }
        }
        const entry = byHoliday.get(holiday.key) ?? { key: holiday.key, items: 0, orders: 0, revenue: 0, lift: null, occurrences: [] };
        entry.items += items;
        entry.orders += orders;
        entry.revenue += revenue;
        entry.occurrences.push({ date: holiday.date, items });
        byHoliday.set(holiday.key, entry);
      }
    }
    const holidays = [...byHoliday.values()].map((entry) => ({
      ...entry,
      lift: perDay > 0 ? Math.round((entry.items / (entry.occurrences.length * HOLIDAY_WINDOW_DAYS) / perDay) * 10) / 10 : null,
    })).sort((a, b) => b.items - a.items);

    const result: SalesAnalytics = {
      range, from, to, granularity,
      series: [...buckets.values()],
      totals,
      soldOut: { count: soldOut.rowCount ?? 0, names: soldOut.rows.slice(0, 12).map((row) => row.name) },
      categories: categories.rows.map((row) => ({ name: row.name, items: Number(row.items), revenue: Number(row.revenue) })),
      holidays,
      audience: await salesAudience(db, from, to, Number(to.slice(0, 4))),
      sellingDays,
    };
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Sales analytics failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The sales figures couldn't be loaded." }, { status: 500 });
  }
}
