import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { publicSiteUrl } from "../giftLink";
import { convertFromEtb, type Pricing } from "../money";
import { getDb } from "./db";
import { chapaConfigured, initializeChapa, verifyChapa } from "./chapa";
import { addBookingNotification, textAboutBooking } from "./services";
import { addShopSaleNotifications } from "./shopOwners";
import { bookingTime } from "../services";
import { sendSms } from "./sms";

// Unpaid Chapa orders hold their stock this long, then are cancelled.
const pendingLifetimeMinutes = 120;

export function siteOrigin(request: Request): string {
  return publicSiteUrl(process.env.AUTH_URL || new URL(request.url).origin);
}

/**
 * Cancels Chapa orders that were never paid and puts their stock back. Each
 * order is checked with Chapa first, in case the payment did go through.
 */
export async function releaseStalePendingOrders(origin: string): Promise<void> {
  if (!chapaConfigured()) return;
  const stale = await getDb().query<{ id: string }>(
    `SELECT id::text FROM orders
      WHERE payment_status = 'pending' AND placed_at < now() - ($1::int * interval '1 minute')
      ORDER BY placed_at LIMIT 20`,
    [pendingLifetimeMinutes],
  );
  for (const { id } of stale.rows) {
    try {
      const outcome = await refreshOrderPayment(id, origin);
      if (outcome === "paid") continue;
      await cancelPendingOrder(id);
    } catch (error) {
      console.error("[mesbo] Releasing unpaid order failed:", error instanceof Error ? error.message : error);
    }
  }
}

export async function cancelPendingOrder(orderId: string) {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const cancelled = await client.query(
      "UPDATE orders SET payment_status = 'cancelled', updated_at = now() WHERE id = $1 AND payment_status = 'pending' RETURNING id",
      [orderId],
    );
    if (cancelled.rowCount) {
      await client.query(
        `UPDATE products SET stock_quantity = products.stock_quantity + items.quantity
           FROM (SELECT product_id, SUM(quantity) AS quantity FROM order_items WHERE order_id = $1 GROUP BY product_id) items
          WHERE products.id = items.product_id`,
        [orderId],
      );
      // Packages hold their products in package_contents (per package).
      await client.query(
        `UPDATE products SET stock_quantity = products.stock_quantity + contents.quantity
           FROM (SELECT (content->>'productId')::uuid AS product_id,
                        SUM((content->>'quantity')::numeric * items.quantity) AS quantity
                   FROM order_items items, jsonb_array_elements(items.package_contents) content
                  WHERE items.order_id = $1 AND items.package_contents IS NOT NULL
                  GROUP BY 1) contents
          WHERE products.id = contents.product_id`,
        [orderId],
      );
      await client.query("UPDATE payment_attempts SET status = 'failed' WHERE order_id = $1 AND status = 'pending'", [orderId]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

type OrderForPayment = {
  id: string;
  order_number: string;
  /** Birr: gifts plus the shipping fee. */
  total: string;
  payment_status: string;
  display_name: string;
  email: string | null;
  phone_e164: string | null;
};

/** Starts a Chapa payment for an order in the buyer's currency and returns the checkout URL. */
export async function startChapaPayment(orderId: string, pricing: Pricing, origin: string): Promise<string> {
  const result = await getDb().query<OrderForPayment>(
    `SELECT orders.id::text, orders.order_number, (orders.subtotal + orders.service_charge + orders.shipping_fee)::text AS total, orders.payment_status,
            users.display_name, profiles.email, profiles.phone_e164
       FROM orders
       JOIN app_users users ON users.id = orders.customer_id
       JOIN customer_profiles profiles ON profiles.user_id = orders.customer_id
      WHERE orders.id = $1`,
    [orderId],
  );
  const order = result.rows[0];
  if (!order) throw new Error("Order not found.");
  if (order.payment_status !== "pending") throw new Error("This order isn't waiting for payment.");

  const amount = convertFromEtb(Number(order.total), pricing);
  if (!(amount > 0)) throw new Error("Nothing to pay for this order.");
  const txRef = `MESBO-${order.order_number}-${randomBytes(3).toString("hex").toUpperCase()}`.slice(0, 50);
  await getDb().query(
    `INSERT INTO payment_attempts (order_id, tx_ref, currency, amount, exchange_rate, exchange_rate_date)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [order.id, txRef, pricing.currency, amount, pricing.etbPerUsd, pricing.rateDate],
  );
  // The order shows what the buyer is being asked to pay.
  await getDb().query(
    `UPDATE orders SET currency = $2, amount_due = $3, exchange_rate = $4, exchange_rate_date = $5,
                       buyer_country = COALESCE($6, buyer_country), updated_at = now()
      WHERE id = $1`,
    [order.id, pricing.currency, amount, pricing.etbPerUsd, pricing.rateDate, pricing.country],
  );
  const [firstName, ...rest] = order.display_name.trim().split(/\s+/);
  const checkoutUrl = await initializeChapa({
    txRef,
    amount,
    currency: pricing.currency,
    firstName: firstName || "Mesob",
    lastName: rest.join(" ") || "Customer",
    email: order.email || undefined,
    phone: order.phone_e164 || undefined,
    orderNumber: order.order_number,
    callbackUrl: `${origin}/api/payments/chapa/callback`,
    returnUrl: `${origin}/checkout/complete?order=${encodeURIComponent(order.id)}`,
  });
  await getDb().query("UPDATE payment_attempts SET checkout_url = $2 WHERE tx_ref = $1", [txRef, checkoutUrl]);
  return checkoutUrl;
}

/**
 * Checks a transaction with Chapa and, if it is a real, complete payment for
 * the right amount and currency, marks the order paid (once).
 */
export async function confirmChapaPayment(txRef: string, origin: string): Promise<"paid" | "pending" | "failed" | "unknown"> {
  const attemptResult = await getDb().query<{ order_id: string; amount: string; currency: string; status: string }>(
    "SELECT order_id::text, amount::text, currency, status FROM payment_attempts WHERE tx_ref = $1",
    [txRef],
  );
  const attempt = attemptResult.rows[0];
  if (!attempt) return "unknown";
  if (attempt.status === "success") return "paid";

  const verification = await verifyChapa(txRef);
  if (!verification) return "pending";
  if (verification.status !== "success") {
    if (verification.status === "failed") {
      await getDb().query("UPDATE payment_attempts SET status = 'failed', verified_at = now() WHERE tx_ref = $1 AND status = 'pending'", [txRef]);
      return "failed";
    }
    return "pending";
  }
  const amountOk = Math.abs(verification.amount - Number(attempt.amount)) < 0.01;
  const currencyOk = verification.currency === attempt.currency;
  const refOk = !verification.txRef || verification.txRef === txRef;
  if (!amountOk || !currencyOk || !refOk) {
    console.error(`[mesbo] Chapa payment ${txRef} doesn't match: ${verification.amount} ${verification.currency}, expected ${attempt.amount} ${attempt.currency}`);
    return "failed";
  }

  const client = await getDb().connect();
  let newlyPaid = false;
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE payment_attempts SET status = 'success', provider_reference = $2, verified_at = now() WHERE tx_ref = $1",
      [txRef, verification.reference],
    );
    const updated = await client.query(
      `UPDATE orders
          SET payment_status = 'paid', paid_at = now(), currency = $2, amount_due = $3,
              exchange_rate = attempt.exchange_rate, exchange_rate_date = attempt.exchange_rate_date, updated_at = now()
         FROM payment_attempts attempt
        WHERE orders.id = $1 AND attempt.tx_ref = $4 AND orders.payment_status <> 'paid'
        RETURNING orders.id`,
      [attempt.order_id, attempt.currency, attempt.amount, txRef],
    );
    newlyPaid = Boolean(updated.rowCount);
    if (newlyPaid) await addOrderPlacedNotification(client, attempt.order_id, true);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  // A booked service: the owner and the recipient are texted now. Otherwise the recipient
  // is texted when a delivery person accepts the order (see /api/delivery/orders/[id]/accept).
  if (newlyPaid) await textAboutBooking(attempt.order_id, origin);
  return "paid";
}

/** Re-checks the latest payment of an order with Chapa. */
export async function refreshOrderPayment(orderId: string, origin: string): Promise<string> {
  const order = await getDb().query<{ payment_status: string; tx_ref: string | null }>(
    `SELECT orders.payment_status,
            (SELECT tx_ref FROM payment_attempts WHERE order_id = orders.id ORDER BY created_at DESC LIMIT 1) AS tx_ref
       FROM orders WHERE orders.id = $1`,
    [orderId],
  );
  const row = order.rows[0];
  if (!row) return "unknown";
  if (row.payment_status !== "pending" || !row.tx_ref || !chapaConfigured()) return row.payment_status;
  const outcome = await confirmChapaPayment(row.tx_ref, origin);
  return outcome === "paid" ? "paid" : "pending";
}

/** Tells the admin and the customer about a new order (when placed without payment, or once paid). */
export async function addOrderPlacedNotification(client: PoolClient, orderId: string, paid: boolean) {
  await client.query("SAVEPOINT order_notification");
  try {
    const info = await client.query<{ customer_id: string | null; order_number: string; recipient_name: string; city: string; has_gift: boolean; currency: string; amount_due: string; service_name: string | null; business_name: string | null; starts_at: Date | null }>(
      `SELECT orders.customer_id::text, orders.order_number, deliveries.recipient_name, deliveries.city, orders.currency, orders.amount_due::text,
              EXISTS (SELECT 1 FROM gifts WHERE gifts.order_id = orders.id) AS has_gift,
              bookings.service_name, bookings.business_name, bookings.starts_at
         FROM orders JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
        WHERE orders.id = $1`,
      [orderId],
    );
    const row = info.rows[0];
    if (row) {
      const paidText = paid ? ` — paid ${row.currency} ${Number(row.amount_due).toFixed(2)} via Chapa` : "";
      await client.query(
        `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
         VALUES ('admin', $1, 'order_placed', $2)`,
        [orderId, `${row.service_name && row.starts_at
          ? `New service booking ${row.order_number}: ${row.service_name} at ${row.business_name} for ${row.recipient_name} on ${bookingTime(row.starts_at)}. Bring the flower or products there before then`
          : `New order ${row.order_number} for ${row.recipient_name} in ${row.city}`}${paidText}${row.has_gift ? " — includes a gift message QR to print" : ""}.`],
      );
      // The customer's own confirmation (also sent by email and Telegram, see notificationEmails.ts).
      if (row.customer_id) {
        const amount = `${row.currency} ${Number(row.amount_due).toFixed(2)}`;
        const booking = row.service_name && row.starts_at;
        await client.query(
          `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message, message_am)
           VALUES ($1, $2, 'order_placed', $3, $4)`,
          [
            row.customer_id,
            orderId,
            booking
              ? `Your booking ${row.order_number} is confirmed: ${row.service_name} at ${row.business_name} for ${row.recipient_name} on ${bookingTime(row.starts_at!)}${paid ? `. Paid ${amount}` : ""}.`
              : `Your order ${row.order_number} for ${row.recipient_name} is confirmed${paid ? ` — paid ${amount}` : ""}. We'll let you know when it's on its way.`,
            booking
              ? `ቀጠሮዎ ${row.order_number} ተረጋግጧል፦ ${row.service_name}፣ ${row.business_name}፣ ለ${row.recipient_name}${paid ? `። የተከፈለ ${amount}` : ""}።`
              : `ለ${row.recipient_name} ያዘዙት ትዕዛዝ ${row.order_number} ተረጋግጧል${paid ? ` — የተከፈለ ${amount}` : ""}። ሲላክ እናሳውቅዎታለን።`,
          ],
        );
      }
    }
    await addBookingNotification(client, orderId);
    await addShopSaleNotifications(client, orderId);
    await client.query("RELEASE SAVEPOINT order_notification");
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT order_notification");
    console.error("[mesbo] New-order notification skipped:", error instanceof Error ? error.message : error);
  }
}

/**
 * Texts the gift recipient that their gift is on its way, with a link to confirm
 * or change the delivery location. Sent once, when a delivery person accepts the
 * order, and only if the buyer allowed it.
 */
export async function notifyGiftRecipient(orderId: string, origin: string): Promise<boolean> {
  const result = await getDb().query<{ id: string; message_code: string; sender: string; recipient_name: string; phone: string }>(
    `SELECT gifts.id::text, gifts.message_code, users.display_name AS sender, deliveries.recipient_name, deliveries.phone
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN app_users users ON users.id = orders.customer_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
      WHERE gifts.order_id = $1 AND gifts.notify_recipient AND gifts.recipient_notified_at IS NULL AND gifts.message_code IS NOT NULL
        -- With a service they were texted when it was booked, and the parcel goes to the service.
        AND NOT EXISTS (SELECT 1 FROM service_bookings WHERE service_bookings.order_id = gifts.order_id)`,
    [orderId],
  );
  const gift = result.rows[0];
  if (!gift) return false;
  // Claim the send first so two confirmations can't text twice.
  const claimed = await getDb().query("UPDATE gifts SET recipient_notified_at = now() WHERE id = $1 AND recipient_notified_at IS NULL RETURNING id", [gift.id]);
  if (!claimed.rowCount) return false;
  const sender = gift.sender.trim().split(/\s+/)[0] || "Someone";
  const recipient = gift.recipient_name.trim().split(/\s+/)[0] || "there";
  try {
    // The link opens the recipient's gift page, where they confirm where to deliver it.
    // The message itself opens later: they scan the QR on the parcel and we text a code.
    await sendSms(
      gift.phone,
      `Mesob: Hi ${recipient}, a gift from ${sender} is on its way to you! ` +
      `Please confirm or change the delivery location: ${publicSiteUrl(origin)}/m/${gift.message_code} ` +
      `When it arrives, scan the QR code on the parcel to open ${sender}'s message.`,
    );
    return true;
  } catch (error) {
    await getDb().query("UPDATE gifts SET recipient_notified_at = NULL WHERE id = $1", [gift.id]).catch(() => undefined);
    console.error("[mesbo] Gift-coming SMS failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
