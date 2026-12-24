import { todayInEthiopia } from "../holidaySale";
import { translator } from "../i18n";
import { placeInCities } from "./adminCities";
import type { Pool, PoolClient } from "pg";
import { ensureSchema, getDb } from "./db";
import { remindDates } from "./datesToRemember";
import { remindRides } from "./rides";

type Db = Pool | PoolClient;

// News for customers: a new product in a category they bought from before, and a shop's or a
// service's sale, near the places they send gifts to. A shop with a city only tells customers who
// sent gifts to that city; Mesob's own products go to everyone who bought from the category.
// What is found goes into customer_news; each customer then gets one notification at most every
// 12 hours with everything waiting (bell, and email or Telegram through the usual senders).
// Customers who stopped sale emails get none.

const EVERY_MS = 5 * 60_000;
const QUIET_HOURS = 12;
const MAX_LINES = 4;

const globalForNews = globalThis as typeof globalThis & { mesobShopNewsAt?: number; mesobShopNewsBusy?: boolean };

/** Active customers who want news, as `users` (with `profiles`). */
const WANTS_NEWS = `
  users.account_status = 'active'
  AND EXISTS (SELECT 1 FROM user_roles roles WHERE roles.user_id = users.id AND roles.role = 'customer')
  AND COALESCE((SELECT profiles.sale_emails FROM customer_profiles profiles WHERE profiles.user_id = users.id), true)`;

/** A paid order of theirs went to a place in the cities ($param: uuid[] expression). */
const sentTo = (param: string) => `EXISTS (
  SELECT 1 FROM orders sent JOIN order_deliveries places ON places.order_id = sent.id
   WHERE sent.customer_id = users.id AND sent.payment_status = 'paid'
     AND ${placeInCities("places.city", "places.latitude", "places.longitude", param)})`;

const am = translator("am");

/** Finds new products and sales, and queues a line for each customer they concern. */
export async function queueShopNews(db: Db = getDb()): Promise<void> {
  // New products customers can buy now: Mesob's own, or a shop owner's once approved and shown.
  const products = await db.query<{ id: string; name: string; category: string; category_id: string; city_id: string | null; seller: string | null }>(
    `SELECT p.id::text, p.name, categories.name AS category, p.category_id::text,
            shops.city_id::text, shops.business_name AS seller
       FROM products p JOIN categories ON categories.id = p.category_id
       LEFT JOIN shop_owner_profiles shops ON shops.user_id = p.owner_id
      WHERE p.news_sent_at IS NULL AND p.is_active AND p.removed_at IS NULL AND p.stock_quantity > 0
      ORDER BY p.created_at LIMIT 50`,
  );
  for (const product of products.rows) {
    const line = `New in ${product.category}: ${product.name}${product.seller ? ` (${product.seller})` : ""}`;
    const lineAm = `አዲስ በ${am(product.category)}፦ ${am(product.name)}${product.seller ? ` (${product.seller})` : ""}`;
    await db.query(
      `INSERT INTO customer_news (user_id, kind, ref, line, line_am)
       SELECT users.id, 'product', $1, $2, $3 FROM app_users users
        WHERE ${WANTS_NEWS}
          AND EXISTS (SELECT 1 FROM orders bought JOIN order_items items ON items.order_id = bought.id
                        JOIN products earlier ON earlier.id = items.product_id
                       WHERE bought.customer_id = users.id AND bought.payment_status = 'paid' AND earlier.category_id = $4)
          AND ($5::uuid IS NULL OR ${sentTo("ARRAY[$5::uuid]")})
       ON CONFLICT DO NOTHING`,
      [product.id, line, lineAm, product.category_id, product.city_id],
    );
    await db.query("UPDATE products SET news_sent_at = now() WHERE id = $1", [product.id]);
  }

  const today = todayInEthiopia();
  // A shop's sale, from its first day: customers who bought from that shop, or from its kind of
  // products and send gifts to its city.
  const shopSales = await db.query<{ owner_id: string; name: string; name_am: string; percent: number; ends_on: string; business: string; category_id: string; city_id: string | null }>(
    `SELECT sales.owner_id::text, sales.name, sales.name_am, sales.percent, to_char(sales.ends_on, 'YYYY-MM-DD') AS ends_on,
            shops.business_name AS business, shops.category_id::text, shops.city_id::text
       FROM shop_owner_sales sales JOIN shop_owner_profiles shops ON shops.user_id = sales.owner_id
      WHERE sales.news_sent_at IS NULL AND sales.enabled AND shops.active AND sales.starts_on <= $1::date AND sales.ends_on >= $1::date`,
    [today],
  );
  for (const sale of shopSales.rows) {
    const line = `${sale.business}: ${sale.name}, ${sale.percent}% off until ${sale.ends_on}`;
    const lineAm = `${sale.business}፦ ${sale.name_am || sale.name}፣ እስከ ${sale.ends_on} ${sale.percent}% ቅናሽ`;
    await db.query(
      `INSERT INTO customer_news (user_id, kind, ref, line, line_am)
       SELECT users.id, 'shop_sale', $1, $2, $3 FROM app_users users
        WHERE ${WANTS_NEWS}
          AND (EXISTS (SELECT 1 FROM orders bought JOIN order_items items ON items.order_id = bought.id
                         JOIN products earlier ON earlier.id = items.product_id
                        WHERE bought.customer_id = users.id AND bought.payment_status = 'paid' AND earlier.owner_id = $1)
            OR (EXISTS (SELECT 1 FROM orders bought JOIN order_items items ON items.order_id = bought.id
                          JOIN products earlier ON earlier.id = items.product_id
                         WHERE bought.customer_id = users.id AND bought.payment_status = 'paid' AND earlier.category_id = $4::uuid)
                AND ($5::uuid IS NULL OR ${sentTo("ARRAY[$5::uuid]")})))
       ON CONFLICT (user_id, kind, ref) DO UPDATE SET line = EXCLUDED.line, line_am = EXCLUDED.line_am, created_at = now(), sent_at = NULL`,
      [sale.owner_id, line, lineAm, sale.category_id, sale.city_id],
    );
    await db.query("UPDATE shop_owner_sales SET news_sent_at = now() WHERE owner_id = $1", [sale.owner_id]);
  }

  // A service's sale: customers who sent gifts or booked in a city where it offers its services.
  const serviceSales = await db.query<{ owner_id: string; name: string; name_am: string; percent: number; ends_on: string; business: string }>(
    `SELECT sales.owner_id::text, sales.name, sales.name_am, sales.percent, to_char(sales.ends_on, 'YYYY-MM-DD') AS ends_on,
            owners.business_name AS business
       FROM service_sales sales JOIN service_owner_profiles owners ON owners.user_id = sales.owner_id
      WHERE sales.news_sent_at IS NULL AND sales.enabled AND owners.active AND sales.starts_on <= $1::date AND sales.ends_on >= $1::date`,
    [today],
  );
  for (const sale of serviceSales.rows) {
    const line = `${sale.business}: ${sale.name}, ${sale.percent}% off until ${sale.ends_on}`;
    const lineAm = `${sale.business}፦ ${sale.name_am || sale.name}፣ እስከ ${sale.ends_on} ${sale.percent}% ቅናሽ`;
    await db.query(
      `INSERT INTO customer_news (user_id, kind, ref, line, line_am)
       SELECT users.id, 'service_sale', $1, $2, $3 FROM app_users users
        WHERE ${WANTS_NEWS}
          AND EXISTS (SELECT 1 FROM orders sent JOIN order_deliveries places ON places.order_id = sent.id
                       WHERE sent.customer_id = users.id AND sent.payment_status = 'paid'
                         AND lower(places.city) IN (SELECT lower(services.city) FROM services
                                                     WHERE services.owner_id = $1 AND services.is_active))
       ON CONFLICT (user_id, kind, ref) DO UPDATE SET line = EXCLUDED.line, line_am = EXCLUDED.line_am, created_at = now(), sent_at = NULL`,
      [sale.owner_id, line, lineAm],
    );
    await db.query("UPDATE service_sales SET news_sent_at = now() WHERE owner_id = $1", [sale.owner_id]);
  }
}

/** One notification per customer with what waits for them, unless they got news in the last 12 hours. */
export async function sendShopNews(db: Db = getDb()): Promise<number> {
  // News older than a week isn't news any more.
  await db.query("DELETE FROM customer_news WHERE sent_at IS NULL AND created_at < now() - interval '7 days'");
  const waiting = await db.query<{ user_id: string; lines: string[]; lines_am: string[] }>(
    `SELECT news.user_id::text, array_agg(news.line ORDER BY news.created_at) AS lines, array_agg(news.line_am ORDER BY news.created_at) AS lines_am
       FROM customer_news news
      WHERE news.sent_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM user_notifications told WHERE told.recipient_user_id = news.user_id
                          AND told.event_type = 'shop_news' AND told.created_at > now() - make_interval(hours => $1))
      GROUP BY news.user_id LIMIT 500`,
    [QUIET_HOURS],
  );
  for (const person of waiting.rows) {
    const more = person.lines.length - MAX_LINES;
    const message = `🎁 New on Mesob · ${person.lines.slice(0, MAX_LINES).join(" · ")}${more > 0 ? ` · and ${more} more` : ""}`;
    const messageAm = `🎁 በመሶብ አዲስ · ${person.lines_am.slice(0, MAX_LINES).join(" · ")}${more > 0 ? ` · እና ሌሎች ${more}` : ""}`;
    // One statement: the notification and marking its news as sent happen together.
    await db.query(
      `WITH told AS (
         INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am) VALUES ($1, 'shop_news', $2, $3) RETURNING id)
       UPDATE customer_news SET sent_at = now() WHERE user_id = $1 AND sent_at IS NULL AND EXISTS (SELECT 1 FROM told)`,
      [person.user_id, message.slice(0, 1000), messageAm.slice(0, 1000)],
    );
  }
  return waiting.rows.length;
}

/** Called by the notification timer: looks for news every few minutes, one run at a time. */
export async function runShopNews(): Promise<void> {
  if (globalForNews.mesobShopNewsBusy || Date.now() - (globalForNews.mesobShopNewsAt ?? 0) < EVERY_MS) return;
  globalForNews.mesobShopNewsBusy = true;
  globalForNews.mesobShopNewsAt = Date.now();
  try {
    await ensureSchema();
    await queueShopNews();
    await sendShopNews();
    // The booking-day text to recipients who haven't pinned their ride pickup yet.
    await remindRides();
    // Birthdays, anniversaries and holidays the customers asked to be reminded of.
    await remindDates();
  } catch (error) {
    console.error("[mesbo] Customer news failed:", error instanceof Error ? error.message : error);
  } finally {
    globalForNews.mesobShopNewsBusy = false;
  }
}
