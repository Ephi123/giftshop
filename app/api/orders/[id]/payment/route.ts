import { NextResponse } from "next/server";
import { requireRoles } from "../../../../lib/server/access";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { refreshOrderPayment, siteOrigin } from "../../../../lib/server/payments";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The buyer's view while paying (Payo) or after returning from Chapa: checks the payment with
// them if it is still pending, then reports the order's payment state.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("customer");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  await ensureSchema();
  const owner = await getDb().query("SELECT 1 FROM orders WHERE id = $1 AND customer_id = $2", [id, access.session.user.id]);
  if (!owner.rowCount) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  try {
    await refreshOrderPayment(id, siteOrigin(request));
  } catch (error) {
    console.error("[mesbo] Payment check failed:", error instanceof Error ? error.message : error);
  }
  const result = await getDb().query<{
    order_number: string; payment_status: string; currency: string; amount_due: string | null; subtotal: string;
    exchange_rate: string | null; exchange_rate_date: string | null; gift_id: string | null; notified: boolean;
    payment_method: string | null; checkout_url: string | null;
  }>(
    `SELECT orders.order_number, orders.payment_status, orders.currency, orders.amount_due::text, orders.subtotal::text,
            orders.exchange_rate::text, to_char(orders.exchange_rate_date, 'YYYY-MM-DD') AS exchange_rate_date,
            gifts.id::text AS gift_id, gifts.recipient_notified_at IS NOT NULL AS notified, orders.payment_method,
            (SELECT checkout_url FROM payment_attempts WHERE order_id = orders.id AND status = 'pending'
              ORDER BY created_at DESC LIMIT 1) AS checkout_url
       FROM orders LEFT JOIN gifts ON gifts.order_id = orders.id
      WHERE orders.id = $1`,
    [id],
  );
  const row = result.rows[0];
  return NextResponse.json({
    orderNumber: row.order_number,
    paymentStatus: row.payment_status,
    currency: row.currency,
    amountDue: Number(row.amount_due ?? row.subtotal),
    subtotalEtb: Number(row.subtotal),
    exchangeRate: row.exchange_rate ? Number(row.exchange_rate) : null,
    exchangeRateDate: row.exchange_rate_date,
    hasGift: Boolean(row.gift_id),
    recipientNotified: Boolean(row.notified),
    paymentMethod: row.payment_method === "payo" ? "payo" : "chapa",
    // Where to pay, while waiting for it.
    ...(row.payment_status === "pending" && row.checkout_url ? { checkoutUrl: row.checkout_url } : {}),
  }, { headers: { "Cache-Control": "no-store" } });
}
