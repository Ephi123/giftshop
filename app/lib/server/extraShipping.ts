import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { formatMoney, convertFromEtb, type Pricing } from "../money";
import { isParcelSize, quoteShipping, type ShippingItem, type ShippingPoint } from "../shipping";
import { initializeChapa } from "./chapa";
import { getDb } from "./db";
import { createPayoOrder } from "./payo";
import { loadShippingRates } from "./shipping";

// When the delivery spot of an order moves (the recipient or an admin changes it), the shipping fee
// is worked out again from the same prices. More than was paid: the buyer pays the difference
// before the order can ship. An order paid on delivery: the delivery person collects it.

const birr = (amount: number) => formatMoney(amount, "ETB");

/**
 * Works the fee out again for the order's current spot, inside the transaction that moved it, and
 * tells the buyer and admin when what's owed changes (by: who moved it, e.g. the recipient's name).
 * Returns what's owed now (birr), and whether the buyer was told (then no other notice is needed).
 */
export async function requoteShipping(client: PoolClient, orderId: string, by = "Mesob"): Promise<{ due: number; told: boolean }> {
  const found = await client.query<{
    order_number: string; customer_id: string; payment_status: string; shipping_fee: number; paid: number; due: number; km_before: number | null;
    latitude: number | null; longitude: number | null; city: string; service: boolean;
  }>(
    `SELECT orders.order_number, orders.customer_id::text, orders.payment_status, orders.shipping_fee::float8 AS shipping_fee,
            orders.extra_shipping_paid::float8 AS paid, orders.extra_shipping_due::float8 AS due,
            COALESCE(orders.extra_shipping_km, orders.shipping_km)::float8 AS km_before,
            deliveries.latitude, deliveries.longitude, deliveries.city,
            EXISTS (SELECT 1 FROM service_bookings WHERE service_bookings.order_id = orders.id) AS service
       FROM orders JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
      WHERE orders.id = $1`,
    [orderId],
  );
  const order = found.rows[0];
  if (!order || order.service) return { due: 0, told: false };
  // Each thing's size, from where it is sold (products in packages too).
  const things = await client.query<{ parcel: string | null; origin: ShippingPoint | null }>(
    `SELECT products.parcel,
            (SELECT json_build_object('latitude', cities.latitude, 'longitude', cities.longitude)
               FROM shop_owner_profiles shops JOIN delivery_cities cities ON cities.id = shops.city_id
              WHERE shops.user_id = products.owner_id) AS origin
       FROM products
      WHERE products.id IN (
        SELECT product_id FROM order_items WHERE order_id = $1 AND product_id IS NOT NULL
        UNION
        SELECT (content->>'productId')::uuid FROM order_items, jsonb_array_elements(package_contents) content
         WHERE order_id = $1 AND package_contents IS NOT NULL)`,
    [orderId],
  );
  const items: ShippingItem[] = things.rows.map((row) => ({ parcel: isParcelSize(row.parcel) ? row.parcel : "small", from: row.origin }));
  const pin = order.latitude !== null && order.longitude !== null ? { latitude: order.latitude, longitude: order.longitude } : null;
  const quote = quoteShipping(await loadShippingRates(), pin, items);
  if (!quote) return { due: order.due, told: false };
  const due = Math.max(0, Math.round((quote.fee - order.shipping_fee - order.paid) * 100) / 100);
  await client.query("UPDATE orders SET extra_shipping_due = $2, extra_shipping_km = $3, updated_at = now() WHERE id = $1", [orderId, due, quote.km]);
  if (Math.abs(due - order.due) < 0.01) return { due, told: false };

  const onDelivery = order.payment_status === "unpaid";
  // How far it was and how far it is now, from where it's sent.
  const km = (value: number) => `${Math.round(value * 10) / 10} km`;
  const far = quote.km !== null
    ? order.km_before !== null && order.km_before > 0 ? ` (${km(quote.km)} instead of ${km(order.km_before)})` : ` (${km(quote.km)})`
    : "";
  const farAm = quote.km !== null
    ? order.km_before !== null && order.km_before > 0 ? ` (ከ${km(order.km_before)} ወደ ${km(quote.km)})` : ` (${km(quote.km)})`
    : "";
  const moved = `${by} changed the delivery location for order ${order.order_number} to ${order.city}${far}.`;
  const movedAm = `${by === "Mesob" ? "መሶብ" : by} የትዕዛዝ ${order.order_number} ማድረሻ ቦታ ወደ ${order.city} ቀይሯል${farAm}።`;
  const [message, messageAm] = due > 0
    ? onDelivery
      ? [`${moved} Shipping costs ${birr(due)} more for the extra distance; the delivery person collects it with the payment.`,
        `${movedAm} ለተጨማሪው ርቀት ማድረሻው ${birr(due)} ይጨምራል፤ አድራሹ ከክፍያው ጋር ይቀበላል።`]
      : [`${moved} Shipping costs ${birr(due)} more for the extra distance. Please pay it in My orders; the gift ships once it's paid.`,
        `${movedAm} ለተጨማሪው ርቀት ማድረሻው ${birr(due)} ይጨምራል። እባክዎ በትዕዛዞቼ ይክፈሉ፤ ስጦታው ከተከፈለ በኋላ ይላካል።`]
    : [`${moved} No extra shipping is needed now.`,
      `${movedAm} አሁን ተጨማሪ የማድረሻ ክፍያ አያስፈልግም።`];
  await client.query(
    `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message, message_am) VALUES ($1, $2, 'delivery_location_confirmed', $3, $4)`,
    [order.customer_id, orderId, message, messageAm],
  );
  await client.query(
    `INSERT INTO user_notifications (recipient_role, order_id, event_type, message) VALUES ('admin', $1, 'delivery_location_confirmed', $2)`,
    [orderId, `${moved} ${due > 0
      ? `It costs ${birr(due)} more shipping${onDelivery ? ", collected on delivery" : "; it can't ship until the buyer pays it"}.`
      : "No extra shipping is needed now."}`],
  );
  return { due, told: true };
}

/** True when an order paid online still owes extra shipping, so it mustn't ship yet. */
export async function owesExtraShipping(orderId: string, db: Pick<PoolClient, "query"> = getDb()): Promise<boolean> {
  const row = (await db.query<{ owes: boolean }>(
    "SELECT payment_status = 'paid' AND extra_shipping_due > 0 AS owes FROM orders WHERE id = $1", [orderId],
  )).rows[0];
  return Boolean(row?.owes);
}

/** Starts the buyer's payment of the extra shipping, the way they paid the order. Returns the page to pay on. */
export async function startExtraShippingPayment(orderId: string, customerId: string, pricing: Pricing, origin: string): Promise<string> {
  const found = await getDb().query<{ order_number: string; payment_method: string | null; payment_status: string; due: number; display_name: string; email: string | null; phone_e164: string | null }>(
    `SELECT orders.order_number, orders.payment_method, orders.payment_status, orders.extra_shipping_due::float8 AS due,
            users.display_name, profiles.email, profiles.phone_e164
       FROM orders JOIN app_users users ON users.id = orders.customer_id
       LEFT JOIN customer_profiles profiles ON profiles.user_id = orders.customer_id
      WHERE orders.id = $1 AND orders.customer_id = $2`,
    [orderId, customerId],
  );
  const order = found.rows[0];
  if (!order) throw new Error("Order not found.");
  if (order.payment_status !== "paid" || !(order.due > 0)) throw new Error("There's no extra shipping to pay on this order.");
  const txRef = `MESBO-${order.order_number}-X${randomBytes(3).toString("hex").toUpperCase()}`.slice(0, 50);
  const returnUrl = `${origin}/account/orders?order=${encodeURIComponent(orderId)}&extra=1`;
  if (order.payment_method === "payo") {
    const payo = await createPayoOrder({ reference: txRef, amount: order.due, description: `Mesob order ${order.order_number}: extra shipping`, callbackUrl: `${origin}/api/payments/payo/webhook`, returnUrl });
    await getDb().query(
      `INSERT INTO payment_attempts (order_id, provider, tx_ref, provider_order_id, currency, amount, checkout_url, purpose, etb_amount)
       VALUES ($1, 'payo', $2, $3, 'ETB', $4, $5, 'extra_shipping', $4)`,
      [orderId, txRef, payo.orderId, order.due, payo.checkoutUrl],
    );
    return payo.checkoutUrl;
  }
  const amount = convertFromEtb(order.due, pricing);
  await getDb().query(
    `INSERT INTO payment_attempts (order_id, tx_ref, currency, amount, exchange_rate, exchange_rate_date, purpose, etb_amount)
     VALUES ($1, $2, $3, $4, $5, $6, 'extra_shipping', $7)`,
    [orderId, txRef, pricing.currency, amount, pricing.etbPerUsd, pricing.rateDate, order.due],
  );
  const [firstName, ...rest] = order.display_name.trim().split(/\s+/);
  const checkoutUrl = await initializeChapa({
    txRef, amount, currency: pricing.currency, firstName: firstName || "Mesob", lastName: rest.join(" ") || "Customer",
    email: order.email || undefined, phone: order.phone_e164 || undefined, orderNumber: order.order_number,
    callbackUrl: `${origin}/api/payments/chapa/callback`, returnUrl,
  });
  await getDb().query("UPDATE payment_attempts SET checkout_url = $2 WHERE tx_ref = $1", [txRef, checkoutUrl]);
  return checkoutUrl;
}

/** An extra shipping payment came through: count it on the order (once) and tell the buyer and admin. */
export async function markExtraShippingPaid(txRef: string, reference: string | null): Promise<"paid" | "failed"> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const attempt = await client.query<{ order_id: string; etb: number; order_number: string; customer_id: string }>(
      `UPDATE payment_attempts SET status = 'success', provider_reference = COALESCE($2, provider_reference), verified_at = now()
         FROM orders WHERE payment_attempts.tx_ref = $1 AND payment_attempts.status <> 'success' AND orders.id = payment_attempts.order_id
       RETURNING payment_attempts.order_id::text, COALESCE(payment_attempts.etb_amount, payment_attempts.amount)::float8 AS etb,
                 orders.order_number, orders.customer_id::text`,
      [txRef, reference],
    );
    const row = attempt.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return "paid";
    }
    await client.query(
      `UPDATE orders SET extra_shipping_paid = extra_shipping_paid + $2, extra_shipping_due = GREATEST(0, extra_shipping_due - $2), updated_at = now()
        WHERE id = $1`,
      [row.order_id, row.etb],
    );
    await client.query(
      `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message, message_am) VALUES ($1, $2, 'order_status_updated', $3, $4)`,
      [row.customer_id, row.order_id, `Thank you! The extra shipping of ${birr(row.etb)} for order ${row.order_number} is paid; it can ship now.`,
        `እናመሰግናለን! ለትዕዛዝ ${row.order_number} ተጨማሪ የማድረሻ ክፍያ ${birr(row.etb)} ተከፍሏል፤ አሁን መላክ ይችላል።`],
    );
    await client.query(
      `INSERT INTO user_notifications (recipient_role, order_id, event_type, message) VALUES ('admin', $1, 'order_status_updated', $2)`,
      [row.order_id, `Order ${row.order_number}: the buyer paid ${birr(row.etb)} extra shipping. It can ship now.`],
    );
    await client.query("COMMIT");
    return "paid";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
