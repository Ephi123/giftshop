import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../../lib/server/access";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { startExtraShippingPayment } from "../../../../lib/server/extraShipping";
import { confirmChapaPayment, confirmPayoPayment, siteOrigin } from "../../../../lib/server/payments";
import { lookupPayoOrder, payoConfigured } from "../../../../lib/server/payo";
import { chapaConfigured } from "../../../../lib/server/chapa";
import { pricingFor } from "../../../../lib/server/pricing";

// The buyer pays the extra shipping after the delivery spot moved farther (POST: the page to pay
// on), and on coming back checks whether it went through (GET).

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  try {
    await ensureSchema();
    const checkoutUrl = await startExtraShippingPayment(id, access.session.user.id, await pricingFor(request.headers), siteOrigin(request));
    return NextResponse.json({ checkoutUrl });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Order not found." || message.startsWith("There's no extra shipping")) return NextResponse.json({ error: message }, { status: 409 });
    console.error("[mesbo] Extra shipping payment failed to start:", message);
    return NextResponse.json({ error: "We couldn't open the payment page. Please try again in a moment." }, { status: 502 });
  }
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  await ensureSchema();
  const latest = (await getDb().query<{ tx_ref: string; provider: string; provider_order_id: string | null; status: string }>(
    `SELECT attempts.tx_ref, attempts.provider, attempts.provider_order_id, attempts.status
       FROM payment_attempts attempts JOIN orders ON orders.id = attempts.order_id
      WHERE attempts.order_id = $1 AND orders.customer_id = $2 AND attempts.purpose = 'extra_shipping'
      ORDER BY attempts.created_at DESC LIMIT 1`,
    [id, access.session.user.id],
  )).rows[0];
  try {
    if (latest?.status === "pending") {
      const origin = siteOrigin(request);
      if (latest.provider === "payo" && latest.provider_order_id && payoConfigured()) {
        const payo = await lookupPayoOrder(latest.provider_order_id);
        if (payo) await confirmPayoPayment(latest.provider_order_id, payo, origin);
      } else if (latest.provider !== "payo" && chapaConfigured()) {
        await confirmChapaPayment(latest.tx_ref, origin);
      }
    }
  } catch (error) {
    console.error("[mesbo] Extra shipping check failed:", error instanceof Error ? error.message : error);
  }
  const order = (await getDb().query<{ due: number }>(
    "SELECT extra_shipping_due::float8 AS due FROM orders WHERE id = $1 AND customer_id = $2", [id, access.session.user.id],
  )).rows[0];
  return NextResponse.json({ due: order?.due ?? 0 });
}
