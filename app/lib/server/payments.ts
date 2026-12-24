import { addDealerSaleNotification } from "./dealers";
import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { publicSiteUrl } from "../giftLink";
import { convertFromEtb, type Pricing } from "../money";
import { getDb } from "./db";
import { chapaConfigured, initializeChapa, verifyChapa } from "./chapa";
import { createPayoOrder, lookupPayoOrder, payoConfigured, type PayoStatus } from "./payo";
import { isLocalBuyer, paymentMethodNames, paymentMethodsFor, type PaymentMethod } from "../paymentMethods";
import { addBookingNotification, textAboutBooking } from "./services";
import { addShopSaleNotifications } from "./shopOwners";
import { bookingTime } from "../services";
import { sendSms } from "./sms";
import { markExtraShippingPaid } from "./extraShipping";
import { sendNotificationEmails } from "./notificationEmails";
import { sendNotificationTelegrams, sendTelegramToPhone } from "./notificationTelegram";
import { rewardReferrer } from "./referrals";

// Unpaid online orders hold their stock this long, then are cancelled.
const pendingLifetimeMinutes = 120;

/** Chapa's fee (percent) on orders paid by Chapa in Ethiopia (Admin → Charges & shipping). */
export async function loadChapaFeePercent(): Promise<number> {
  const result = await getDb().query<{ percent: string }>("SELECT chapa_local_fee_percent::text AS percent FROM payment_settings WHERE id");
  return Number(result.rows[0]?.percent ?? 0);
}

export async function saveChapaFeePercent(percent: number): Promise<void> {
  await getDb().query(
    `INSERT INTO payment_settings (id, chapa_local_fee_percent, updated_at) VALUES (true, $1, now())
     ON CONFLICT (id) DO UPDATE SET chapa_local_fee_percent = EXCLUDED.chapa_local_fee_percent, updated_at = now()`,
    [percent],
  );
}

export type PaymentOptions = { local: boolean; methods: PaymentMethod[]; chapaFeePercent: number };

/** How this customer can pay: in Ethiopia Payo first, then Chapa with its fee; abroad Chapa. */
export async function paymentOptions(pricing: Pricing): Promise<PaymentOptions> {
  const local = isLocalBuyer(pricing);
  const methods = paymentMethodsFor(local, { payo: payoConfigured(), chapa: chapaConfigured() });
  return { local, methods, chapaFeePercent: local && methods.includes("chapa") ? await loadChapaFeePercent() : 0 };
}

export function onlinePaymentConfigured(): boolean {
  return chapaConfigured() || payoConfigured();
}

export function siteOrigin(request: Request): string {
  return publicSiteUrl(process.env.AUTH_URL || new URL(request.url).origin);
}

/**
 * Cancels Chapa orders that were never paid and puts their stock back. Each
 * order is checked with Chapa first, in case the payment did go through.
 */
export async function releaseStalePendingOrders(origin: string): Promise<void> {
  if (!onlinePaymentConfigured()) return;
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
      // Sizes counting their own stock get theirs back too.
      await client.query(
        `UPDATE product_size_options sizes SET stock = sizes.stock + items.quantity
           FROM (SELECT product_id, selected_options->>'Size' AS size, SUM(quantity) AS quantity FROM order_items
                  WHERE order_id = $1 AND product_id IS NOT NULL AND selected_options ? 'Size' GROUP BY 1, 2) items
          WHERE sizes.product_id = items.product_id AND sizes.name = items.size AND sizes.stock IS NOT NULL`,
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
  /** Birr: gifts, Mesob's charge, shipping and the payment's fee. */
  total: string;
  payment_status: string;
  payment_method: PaymentMethod | null;
  display_name: string;
  email: string | null;
  phone_e164: string | null;
};

/**
 * Starts paying for an order the way it was placed (Payo or Chapa) and returns the page where the
 * customer pays. Chapa is in the buyer's currency; Payo in birr.
 */
export async function startOrderPayment(orderId: string, pricing: Pricing, origin: string): Promise<{ method: PaymentMethod; checkoutUrl: string }> {
  const result = await getDb().query<OrderForPayment>(
    `SELECT orders.id::text, orders.order_number, orders.payment_method,
            (orders.subtotal - orders.promo_discount - orders.spend_discount + orders.service_charge + orders.shipping_fee + orders.ride_fee + orders.keepsake_fee + orders.payment_fee)::text AS total, orders.payment_status,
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
  if (order.payment_method === "payo") return { method: "payo", checkoutUrl: await startPayo(order, origin) };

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
  return { method: "chapa", checkoutUrl };
}

/** Payo is in birr only, whatever the shop showed. */
async function startPayo(order: OrderForPayment, origin: string): Promise<string> {
  const amount = Math.round(Number(order.total) * 100) / 100;
  if (!(amount > 0)) throw new Error("Nothing to pay for this order.");
  const txRef = `MESBO-${order.order_number}-${randomBytes(3).toString("hex").toUpperCase()}`.slice(0, 50);
  const payo = await createPayoOrder({
    reference: txRef,
    amount,
    description: `Mesob order ${order.order_number}`,
    callbackUrl: `${origin}/api/payments/payo/webhook`,
    returnUrl: `${origin}/checkout/complete?order=${encodeURIComponent(order.id)}`,
  });
  await getDb().query(
    `INSERT INTO payment_attempts (order_id, provider, tx_ref, provider_order_id, currency, amount, checkout_url)
     VALUES ($1, 'payo', $2, $3, 'ETB', $4, $5)`,
    [order.id, txRef, payo.orderId, amount, payo.checkoutUrl],
  );
  await getDb().query(
    "UPDATE orders SET currency = 'ETB', amount_due = $2, exchange_rate = NULL, exchange_rate_date = NULL, updated_at = now() WHERE id = $1",
    [order.id, amount],
  );
  return payo.checkoutUrl;
}

/**
 * What Payo says about one of its orders (from its signed webhook, or from asking it). An approved
 * payment for the right amount marks the order paid, once.
 */
export async function confirmPayoPayment(payoOrderId: string, payo: PayoStatus, origin: string): Promise<"paid" | "pending" | "failed" | "unknown"> {
  const attemptResult = await getDb().query<{ tx_ref: string; amount: string; status: string }>(
    "SELECT tx_ref, amount::text, status FROM payment_attempts WHERE provider = 'payo' AND provider_order_id = $1",
    [payoOrderId],
  );
  const attempt = attemptResult.rows[0];
  if (!attempt) return "unknown";
  if (attempt.status === "success") return "paid";
  if (payo.status === "rejected") {
    await getDb().query("UPDATE payment_attempts SET status = 'failed', verified_at = now() WHERE tx_ref = $1 AND status = 'pending'", [attempt.tx_ref]);
    return "failed";
  }
  if (payo.status !== "approved") return "pending";
  // An answer without an amount is taken as the order's amount; a different one is refused.
  const amountOk = !Number.isFinite(payo.amount) || Math.abs(payo.amount - Number(attempt.amount)) < 0.01;
  if (!amountOk || (payo.currency && payo.currency !== "ETB")) {
    console.error(`[mesbo] Payo payment ${payoOrderId} doesn't match: ${payo.amount} ${payo.currency}, expected ${attempt.amount} ETB`);
    return "failed";
  }
  return markAttemptPaid(attempt.tx_ref, payoOrderId, origin);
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

  return markAttemptPaid(txRef, verification.reference, origin);
}

/**
 * Marks a payment as received and its order paid (once), then tells everyone. A payment that
 * arrives after its order expired (its stock was already put back) only tells the admin, who
 * refunds it or places the order again.
 */
async function markAttemptPaid(txRef: string, reference: string | null, origin: string): Promise<"paid" | "failed"> {
  // Extra shipping on an order already paid: counted on its own, the order stays as it is.
  const purpose = (await getDb().query<{ purpose: string }>("SELECT purpose FROM payment_attempts WHERE tx_ref = $1", [txRef])).rows[0]?.purpose;
  if (purpose === "extra_shipping") return markExtraShippingPaid(txRef, reference);
  const client = await getDb().connect();
  let newlyPaid = false;
  let orderId = "";
  try {
    await client.query("BEGIN");
    const attempt = await client.query<{ order_id: string; provider: string; amount: string; currency: string; payment_status: string; order_number: string }>(
      `UPDATE payment_attempts SET status = 'success', provider_reference = COALESCE($2, provider_reference), verified_at = now()
        FROM orders WHERE payment_attempts.tx_ref = $1 AND orders.id = payment_attempts.order_id
        RETURNING payment_attempts.order_id::text, payment_attempts.provider, payment_attempts.amount::text, payment_attempts.currency,
                  orders.payment_status, orders.order_number`,
      [txRef, reference],
    );
    const row = attempt.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return "failed";
    }
    orderId = row.order_id;
    if (row.payment_status === "cancelled") {
      await client.query(
        `INSERT INTO user_notifications (recipient_role, order_id, event_type, message) VALUES ('admin', $1, 'order_placed', $2)`,
        [orderId, `A payment of ${row.currency} ${Number(row.amount).toFixed(2)} via ${paymentMethodNames[row.provider as PaymentMethod] ?? row.provider} arrived for order ${row.order_number} after it expired and was cancelled. Refund it, or contact the customer to place the order again.`],
      );
      await client.query("COMMIT");
      return "failed";
    }
    const updated = await client.query(
      `UPDATE orders
          SET payment_status = 'paid', paid_at = now(), currency = attempt.currency, amount_due = attempt.amount,
              exchange_rate = attempt.exchange_rate, exchange_rate_date = attempt.exchange_rate_date, updated_at = now()
         FROM payment_attempts attempt
        WHERE orders.id = $1 AND attempt.tx_ref = $2 AND orders.payment_status <> 'paid'
        RETURNING orders.id`,
      [orderId, txRef],
    );
    newlyPaid = Boolean(updated.rowCount);
    if (newlyPaid) await addOrderPlacedNotification(client, orderId, true);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  // A booked service: the owner and the recipient are texted now. A gift: the recipient is told
  // now to confirm where to deliver it, and the buyer's confirmation goes by email and Telegram.
  if (newlyPaid) {
    await textAboutBooking(orderId, origin);
    await afterOrderConfirmed(orderId, origin);
  }
  return "paid";
}

/** Re-checks the latest payment of an order with Chapa or Payo. */
export async function refreshOrderPayment(orderId: string, origin: string): Promise<string> {
  const order = await getDb().query<{ payment_status: string; tx_ref: string | null; provider: string | null; provider_order_id: string | null }>(
    `SELECT orders.payment_status, latest.tx_ref, latest.provider, latest.provider_order_id
       FROM orders
       LEFT JOIN LATERAL (SELECT tx_ref, provider, provider_order_id FROM payment_attempts
                           WHERE order_id = orders.id ORDER BY created_at DESC LIMIT 1) latest ON true
      WHERE orders.id = $1`,
    [orderId],
  );
  const row = order.rows[0];
  if (!row) return "unknown";
  if (row.payment_status !== "pending" || !row.tx_ref) return row.payment_status;
  if (row.provider === "payo") {
    if (!payoConfigured() || !row.provider_order_id) return row.payment_status;
    const payo = await lookupPayoOrder(row.provider_order_id);
    if (!payo) return "pending";
    return (await confirmPayoPayment(row.provider_order_id, payo, origin)) === "paid" ? "paid" : "pending";
  }
  if (!chapaConfigured()) return row.payment_status;
  const outcome = await confirmChapaPayment(row.tx_ref, origin);
  return outcome === "paid" ? "paid" : "pending";
}

/**
 * Right after an order is paid (or placed to pay on delivery): the recipient gets the link to confirm
 * the location, and the buyer's confirmation goes out by email and Telegram at once, not on the next run.
 */
export async function afterOrderConfirmed(orderId: string, origin: string) {
  await notifyGiftRecipient(orderId, origin).catch((error: unknown) =>
    console.error("[mesbo] Telling the recipient failed:", error instanceof Error ? error.message : error));
  // A friend's first order with an invite code, now paid: the inviter's reward.
  await rewardReferrer(orderId).catch((error: unknown) =>
    console.error("[mesbo] Invite reward failed:", error instanceof Error ? error.message : error));
  void sendNotificationEmails().catch(() => undefined);
  void sendNotificationTelegrams().catch(() => undefined);
}

/** Tells the admin and the customer about a new order (when placed without payment, or once paid). */
export async function addOrderPlacedNotification(client: PoolClient, orderId: string, paid: boolean) {
  await client.query("SAVEPOINT order_notification");
  try {
    const info = await client.query<{ payment_method: string | null; customer_id: string | null; order_number: string; recipient_name: string; city: string; has_gift: boolean; tells_recipient: boolean; for_self: boolean; currency: string; amount_due: string; service_name: string | null; business_name: string | null; starts_at: Date | null }>(
      `SELECT orders.payment_method, orders.customer_id::text, orders.order_number, deliveries.recipient_name, deliveries.city, orders.currency, orders.amount_due::text,
              EXISTS (SELECT 1 FROM gifts WHERE gifts.order_id = orders.id) AS has_gift,
              (NOT orders.for_self AND orders.notify_recipient AND (orders.recipient_code IS NOT NULL OR EXISTS (SELECT 1 FROM gifts WHERE gifts.order_id = orders.id AND gifts.notify_recipient))) AS tells_recipient, orders.for_self,
              bookings.service_name, bookings.business_name, bookings.starts_at
         FROM orders JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
        WHERE orders.id = $1`,
      [orderId],
    );
    const row = info.rows[0];
    if (row) {
      const paidText = paid ? ` — paid ${row.currency} ${Number(row.amount_due).toFixed(2)} via ${paymentMethodNames[row.payment_method as PaymentMethod] ?? "Chapa"}` : "";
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
              : `Your order ${row.order_number} for ${row.recipient_name} is confirmed${paid ? ` — paid ${amount}` : ""}. ${row.for_self ? "Track it" : "Track your gift"} any time with the button below or in My orders${row.tells_recipient ? `; we've sent ${row.recipient_name} a link to confirm where to deliver it` : ""}. We'll let you know when it's on its way.`,
            booking
              ? `ቀጠሮዎ ${row.order_number} ተረጋግጧል፦ ${row.service_name}፣ ${row.business_name}፣ ለ${row.recipient_name}${paid ? `። የተከፈለ ${amount}` : ""}።`
              : `ለ${row.recipient_name} ያዘዙት ትዕዛዝ ${row.order_number} ተረጋግጧል${paid ? ` — የተከፈለ ${amount}` : ""}። ${row.for_self ? "ትዕዛዝዎን" : "ስጦታዎን"} በማንኛውም ጊዜ ከታች ባለው ቁልፍ ወይም በትዕዛዞቼ ይከታተሉ${row.tells_recipient ? `፤ ለ${row.recipient_name} የሚደርስበትን ቦታ እንዲያረጋግጡ ሊንክ ልከናል` : ""}። ሲላክ እናሳውቅዎታለን።`,
          ],
        );
      }
    }
    await addBookingNotification(client, orderId);
    await addShopSaleNotifications(client, orderId);
    await addDealerSaleNotification(client, orderId);
    await client.query("RELEASE SAVEPOINT order_notification");
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT order_notification");
    console.error("[mesbo] New-order notification skipped:", error instanceof Error ? error.message : error);
  }
}

/**
 * Tells the gift recipient a gift is coming, with a link to confirm or change the delivery
 * location: by SMS, and on Telegram too when their phone belongs to a Mesob account with Telegram.
 * Sent once, as soon as the order is paid (or placed to pay on delivery), and only if the buyer
 * allowed it and the order isn't for the buyer themselves. The link is the gift message's, or,
 * without a message, the order's own (orders.recipient_code). A delivery person accepting the
 * order tries again if it hadn't gone.
 */
export async function notifyGiftRecipient(orderId: string, origin: string): Promise<boolean> {
  type Target = { id: string; code: string; sender: string; recipient_name: string; phone: string };
  const db = getDb();
  // With a service they were texted when it was booked, and the parcel goes to the service.
  const noBooking = "NOT EXISTS (SELECT 1 FROM service_bookings WHERE service_bookings.order_id = orders.id)";
  const withMessage = await db.query<Target>(
    `SELECT gifts.id::text, gifts.message_code AS code, users.display_name AS sender, deliveries.recipient_name, deliveries.phone
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN app_users users ON users.id = orders.customer_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
      WHERE gifts.order_id = $1 AND gifts.notify_recipient AND gifts.recipient_notified_at IS NULL AND gifts.message_code IS NOT NULL
        AND NOT orders.for_self AND ${noBooking}`,
    [orderId],
  );
  let target = withMessage.rows[0];
  const hasMessage = Boolean(target);
  if (!target) {
    const plain = await db.query<Target>(
      `SELECT orders.id::text, orders.recipient_code AS code, users.display_name AS sender, deliveries.recipient_name, deliveries.phone
         FROM orders
         JOIN app_users users ON users.id = orders.customer_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
        WHERE orders.id = $1 AND NOT orders.for_self AND orders.notify_recipient AND orders.recipient_notified_at IS NULL
          AND orders.recipient_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM gifts WHERE gifts.order_id = orders.id)
          AND ${noBooking}`,
      [orderId],
    );
    target = plain.rows[0];
  }
  if (!target) return false;
  const table = hasMessage ? "gifts" : "orders";
  // Claim the send first so two confirmations can't text twice.
  const claimed = await db.query(`UPDATE ${table} SET recipient_notified_at = now() WHERE id = $1 AND recipient_notified_at IS NULL RETURNING id`, [target.id]);
  if (!claimed.rowCount) return false;
  const sender = target.sender.trim().split(/\s+/)[0] || "Someone";
  const recipient = target.recipient_name.trim().split(/\s+/)[0] || "there";
  try {
    // The link opens the recipient's page, where they confirm where to deliver it. A message itself
    // opens later: they scan the QR on the parcel and we text a code.
    const link = `${publicSiteUrl(origin)}/m/${target.code}`;
    const qrLine = hasMessage ? ` When it arrives, scan the QR code on the parcel to open ${sender}'s message.` : "";
    await sendSms(target.phone, `Mesob: Hi ${recipient}, a gift from ${sender} is coming to you! Please confirm or change where to deliver it: ${link}${qrLine}`);
    await sendTelegramToPhone(
      target.phone,
      `Hi ${recipient}, a gift from ${sender} is coming to you! Please confirm or change where to deliver it.${qrLine}\n\nሰላም ${recipient}፣ ከ${sender} ስጦታ እየመጣልዎት ነው! እባክዎ የሚደርስበትን ቦታ ያረጋግጡ ወይም ይቀይሩ።`,
      "Confirm the location · ቦታውን ያረጋግጡ",
      `/m/${target.code}`,
    ).catch(() => false);
    return true;
  } catch (error) {
    await db.query(`UPDATE ${table} SET recipient_notified_at = NULL WHERE id = $1`, [target.id]).catch(() => undefined);
    console.error("[mesbo] Gift-coming SMS failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
