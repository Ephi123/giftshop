import type { Pool } from "pg";
import { ageGroupOf, ageGroups } from "../customerAbout";
import type { AudienceRow, SalesAudience } from "../analytics";
import { measuredUnits } from "../units";

// Admin → Sales: who buys, where, what and when. A sale is an order paid, or placed to pay on
// delivery. Times are Addis Ababa time; money is the products' price in birr (no shipping or fees).

const ZONE = "Africa/Addis_Ababa";
const ITEMS = `CASE WHEN items.sale_unit IN (${measuredUnits.map((unit) => `'${unit}'`).join(", ")}) THEN 1 ELSE items.quantity END`;
const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type OrderRow = {
  id: string; customer_id: string; weekday: number; hour: number; country: string; city: string;
  sex: string | null; birth_year: number | null; revenue: number; items: number;
};

class Tally {
  private rows = new Map<string, { orders: number; items: number; revenue: number; buyers: Set<string> }>();
  add(key: string, order: { customer_id: string; items: number; revenue: number }) {
    const row = this.rows.get(key) ?? { orders: 0, items: 0, revenue: 0, buyers: new Set<string>() };
    row.orders += 1;
    row.items += order.items;
    row.revenue += order.revenue;
    row.buyers.add(order.customer_id);
    this.rows.set(key, row);
  }
  list(order?: readonly string[]): AudienceRow[] {
    const keys = order ?? [...this.rows.keys()].sort((a, b) => (this.rows.get(b)!.revenue - this.rows.get(a)!.revenue) || a.localeCompare(b));
    return keys.map((key) => {
      const row = this.rows.get(key);
      return { key, orders: row?.orders ?? 0, items: Math.round((row?.items ?? 0) * 1000) / 1000, revenue: Math.round((row?.revenue ?? 0) * 100) / 100, buyers: row?.buyers.size ?? 0 };
    });
  }
}

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const birr = (amount: number) => `${Math.round(amount).toLocaleString("en-US")} ETB`;

export async function salesAudience(db: Pool, from: string, to: string, thisYear: number): Promise<SalesAudience> {
  const inRange = `orders.payment_status IN ('paid', 'unpaid') AND (orders.placed_at AT TIME ZONE '${ZONE}')::date BETWEEN $1::date AND $2::date`;
  const [orders, products, categories, firsts, repeat, never, knownCities] = await Promise.all([
    db.query<OrderRow>(
      `SELECT orders.id::text, orders.customer_id::text,
              extract(dow FROM orders.placed_at AT TIME ZONE '${ZONE}')::int AS weekday,
              extract(hour FROM orders.placed_at AT TIME ZONE '${ZONE}')::int AS hour,
              COALESCE(orders.buyer_country, '') AS country, COALESCE(NULLIF(initcap(trim(deliveries.city)), ''), 'Not given') AS city,
              users.sex, users.birth_year,
              sum(items.quantity * items.unit_price)::float8 AS revenue, sum(${ITEMS})::float8 AS items
         FROM orders
         JOIN order_items items ON items.order_id = orders.id
         JOIN app_users users ON users.id = orders.customer_id
         LEFT JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
        WHERE ${inRange}
        GROUP BY orders.id, deliveries.city, users.sex, users.birth_year`,
      [from, to],
    ),
    db.query<{ key: string; category: string; orders: string; items: string; revenue: string; buyers: string }>(
      `SELECT items.product_name AS key,
              CASE WHEN items.is_service THEN 'Services' WHEN items.package_contents IS NOT NULL THEN 'Packages' ELSE COALESCE(categories.name, 'Removed products') END AS category,
              count(DISTINCT orders.id)::text AS orders, sum(${ITEMS})::text AS items,
              sum(items.quantity * items.unit_price)::text AS revenue, count(DISTINCT orders.customer_id)::text AS buyers
         FROM orders JOIN order_items items ON items.order_id = orders.id
         LEFT JOIN products ON products.id = items.product_id
         LEFT JOIN categories ON categories.id = products.category_id
        WHERE ${inRange}
        GROUP BY 1, 2 ORDER BY sum(items.quantity * items.unit_price) DESC LIMIT 15`,
      [from, to],
    ),
    // What each group buys: category by sex and birth year.
    db.query<{ category: string; sex: string | null; birth_year: number | null; revenue: number }>(
      `SELECT CASE WHEN items.is_service THEN 'Services' WHEN items.package_contents IS NOT NULL THEN 'Packages' ELSE COALESCE(categories.name, 'Removed products') END AS category,
              users.sex, users.birth_year, sum(items.quantity * items.unit_price)::float8 AS revenue
         FROM orders JOIN order_items items ON items.order_id = orders.id
         JOIN app_users users ON users.id = orders.customer_id
         LEFT JOIN products ON products.id = items.product_id
         LEFT JOIN categories ON categories.id = products.category_id
        WHERE ${inRange}
        GROUP BY 1, 2, 3`,
      [from, to],
    ),
    db.query<{ customer_id: string; first_day: string }>(
      `SELECT customer_id::text, min((placed_at AT TIME ZONE '${ZONE}')::date)::text AS first_day
         FROM orders WHERE payment_status IN ('paid', 'unpaid') GROUP BY customer_id`,
    ),
    db.query<{ buyers: string; repeaters: string }>(
      `SELECT count(*)::text AS buyers, count(*) FILTER (WHERE n >= 2)::text AS repeaters
         FROM (SELECT customer_id, count(*) AS n FROM orders WHERE payment_status IN ('paid', 'unpaid') GROUP BY customer_id) buyers`,
    ),
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app_users users
        WHERE users.account_status = 'active' AND EXISTS (SELECT 1 FROM user_roles roles WHERE roles.user_id = users.id AND roles.role = 'customer')
          AND NOT EXISTS (SELECT 1 FROM orders WHERE orders.customer_id = users.id AND orders.payment_status IN ('paid', 'unpaid'))`,
    ),
    db.query<{ name: string }>("SELECT name FROM delivery_cities").catch(() => ({ rows: [] as { name: string }[] })),
  ]);
  // Typed city names ("Adiss Abeba") counted as the delivery city they mean ("Addis Ababa").
  const cityKey = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "").replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1");
  const cityNames = new Map(knownCities.rows.map((row) => [cityKey(row.name), row.name]));
  const cityOf = (name: string) => cityNames.get(cityKey(name)) ?? name;

  const cities = new Tally(), countries = new Tally(), weekdays = new Tally(), hours = new Tally(), sexes = new Tally(), ages = new Tally();
  const ageOf = (year: number | null) => (year ? ageGroupOf(thisYear - year) : "unknown");
  const buyers = new Set<string>(), abroad = new Set<string>(), told = new Set<string>();
  for (const order of orders.rows) {
    cities.add(order.city === "Not given" ? order.city : cityOf(order.city), order);
    countries.add(order.country, order);
    weekdays.add(String(order.weekday), order);
    hours.add(String(order.hour), order);
    sexes.add(order.sex ?? "unknown", order);
    ages.add(ageOf(order.birth_year), order);
    buyers.add(order.customer_id);
    if (order.country && order.country !== "ET") abroad.add(order.customer_id);
    if (order.sex || order.birth_year) told.add(order.customer_id);
  }
  const firstDay = new Map(firsts.rows.map((row) => [row.customer_id, row.first_day]));
  const newBuyers = [...buyers].filter((id) => (firstDay.get(id) ?? "") >= from).length;

  // Top category for each sex and each age group.
  const byGroup = new Map<string, Map<string, number>>();
  const addTo = (group: string, category: string, revenue: number) => {
    const map = byGroup.get(group) ?? new Map<string, number>();
    map.set(category, (map.get(category) ?? 0) + revenue);
    byGroup.set(group, map);
  };
  for (const row of categories.rows) {
    if (row.sex) addTo(row.sex, row.category, Number(row.revenue));
    if (row.birth_year) addTo(ageOf(row.birth_year), row.category, Number(row.revenue));
  }
  const favourites = ["female", "male", ...ageGroups].flatMap((group) => {
    const map = byGroup.get(group);
    if (!map) return [];
    const total = [...map.values()].reduce((sum, value) => sum + value, 0);
    const [category, revenue] = [...map.entries()].sort((a, b) => b[1] - a[1])[0];
    return [{ group, category, share: percent(revenue, total) }];
  });

  const result: SalesAudience = {
    cities: cities.list(),
    countries: countries.list(),
    products: products.rows.map((row) => ({ key: row.key, category: row.category, orders: Number(row.orders), items: Number(row.items), revenue: Number(row.revenue), buyers: Number(row.buyers) })),
    weekdays: weekdays.list(["0", "1", "2", "3", "4", "5", "6"]),
    hours: hours.list(Array.from({ length: 24 }, (_, hour) => String(hour))),
    sexes: sexes.list(["female", "male", "unknown"]),
    ages: ages.list([...ageGroups, "unknown"]),
    favourites,
    customers: {
      buyers: buyers.size,
      newBuyers,
      returning: buyers.size - newBuyers,
      repeatShare: percent(Number(repeat.rows[0]?.repeaters ?? 0), Number(repeat.rows[0]?.buyers ?? 0)),
      abroad: abroad.size,
      told: percent(told.size, buyers.size),
      neverBought: Number(never.rows[0]?.n ?? 0),
    },
    insights: [],
  };
  result.insights = insightsFor(result);
  return result;
}

/** A few plain sentences on what to do with the figures. */
export function insightsFor(data: SalesAudience): string[] {
  const out: string[] = [];
  const total = data.weekdays.reduce((sum, row) => sum + row.revenue, 0);
  if (!total) return ["No sales in this period yet. Once orders come in, this shows who buys, where and when."];
  const best = <T extends AudienceRow>(rows: T[]) => rows.filter((row) => row.orders > 0).sort((a, b) => b.revenue - a.revenue)[0];

  const city = best(data.cities.filter((row) => row.key !== "Not given"));
  if (city) {
    const others = data.cities.filter((row) => row.key !== city.key && row.key !== "Not given" && row.orders > 0);
    out.push(`${percent(city.revenue, total)}% of sales go to ${city.key}.${others.length ? ` Next: ${others.slice(0, 2).map((row) => row.key).join(" and ")}. Try a holiday sale or local shops there to grow them.` : " Every sale goes there: adding a second city is the clearest way to meet new customers."}`);
  }
  // When: by number of orders, like the charts (one big order shouldn't decide the busiest day).
  const busiest = (rows: AudienceRow[]) => rows.filter((row) => row.orders > 0).sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)[0];
  const day = busiest(data.weekdays), hour = busiest(data.hours);
  if (day && hour) {
    const quiet = data.weekdays.filter((row) => row.orders > 0).sort((a, b) => a.orders - b.orders || a.revenue - b.revenue)[0];
    out.push(`Most orders come on ${weekdayNames[Number(day.key)]}s, around ${hour.key.padStart(2, "0")}:00 Addis time. Send messages and start sales just before then${quiet && quiet.key !== day.key ? `; ${weekdayNames[Number(quiet.key)]} is quietest, a good day for a small discount` : ""}.`);
  }
  const abroad = data.countries.filter((row) => row.key && row.key !== "ET").reduce((sum, row) => sum + row.revenue, 0);
  if (abroad > 0) {
    const top = best(data.countries.filter((row) => row.key && row.key !== "ET"));
    out.push(`${percent(abroad, total)}% of sales come from customers abroad${top ? `, most from ${top.key}` : ""}. Diaspora holidays (Genna, Fasika, Meskel, Mother's Day) are worth promoting there.`);
  } else {
    out.push("No sales from abroad yet. Sharing Mesob with the Ethiopian diaspora (they send gifts home for holidays) could open a new group of customers.");
  }
  const women = data.sexes.find((row) => row.key === "female"), men = data.sexes.find((row) => row.key === "male");
  if (women && men && women.revenue + men.revenue > 0) {
    const lead = women.revenue >= men.revenue ? ["Women", "men", men] as const : ["Men", "women", women] as const;
    const fav = data.favourites.find((row) => row.group === (lead[2] === men ? "male" : "female"));
    out.push(`${lead[0]} buy ${percent(Math.max(women.revenue, men.revenue), women.revenue + men.revenue)}% of sales among customers who said.${fav ? ` ${lead[1][0].toUpperCase()}${lead[1].slice(1)} mostly buy ${fav.category}: feature it to reach more of them.` : ""}`);
  }
  const age = best(data.ages.filter((row) => row.key !== "unknown"));
  if (age) {
    const fav = data.favourites.find((row) => row.group === age.key);
    out.push(`The ${age.key} age group spends most${fav ? `, mostly on ${fav.category} (${fav.share}%)` : ""}. Age groups with few sales are customers still to win.`);
  }
  if (data.customers.told < 50) out.push(`${data.customers.told ? `Only ${data.customers.told}% of buyers have` : "No buyers have"} told their sex or age (Account → About you). Ask them in a message to make these figures more reliable.`);
  if (data.customers.buyers) {
    out.push(`${data.customers.newBuyers} of ${data.customers.buyers} buyers are new this period; ${data.customers.repeatShare}% of all customers have ordered more than once.${data.customers.repeatShare < 30 ? " A thank-you code for a second order could bring more of them back." : ""}`);
  }
  if (data.customers.neverBought > 0) out.push(`${data.customers.neverBought} people signed up but never bought. A welcome message with a promo code could turn them into customers.`);
  const product = data.products[0];
  if (product) out.push(`Best seller: ${product.key} (${birr(product.revenue)}). Keep it in stock, especially before holidays.`);
  return out;
}
