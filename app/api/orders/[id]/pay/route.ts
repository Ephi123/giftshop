import { NextResponse } from "next/server";
import { requireRoles } from "../../../../lib/server/access";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { onlinePaymentConfigured, refreshOrderPayment, siteOrigin, startOrderPayment } from "../../../../lib/server/payments";
import { pricingFor } from "../../../../lib/server/pricing";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "Pay now" for an order whose payment wasn't finished: a fresh checkout the way it was placed
// (Payo in birr, or Chapa at today's price in the buyer's currency).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("customer");
  if (!access.ok) return access.response;
  if (!onlinePaymentConfigured()) return NextResponse.json({ error: "Online payment isn't available right now." }, { status: 503 });
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  await ensureSchema();
  const owner = await getDb().query<{ payment_status: string }>(
    "SELECT payment_status FROM orders WHERE id = $1 AND customer_id = $2",
    [id, access.session.user.id],
  );
  const order = owner.rows[0];
  if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  const origin = siteOrigin(request);
  // Maybe the last attempt did succeed.
  const current = await refreshOrderPayment(id, origin).catch(() => order.payment_status);
  if (current === "paid") return NextResponse.json({ paid: true });
  if (current === "cancelled") {
    return NextResponse.json({ error: "This order expired before it was paid. Please place it again from the shop." }, { status: 409 });
  }
  if (current !== "pending") return NextResponse.json({ error: "This order doesn't need online payment." }, { status: 409 });
  try {
    const { method, checkoutUrl } = await startOrderPayment(id, await pricingFor(request.headers), origin);
    return NextResponse.json({ checkoutUrl, method });
  } catch (error) {
    console.error("[mesbo] Pay-again failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "We couldn't open the payment page. Please try again in a moment." }, { status: 502 });
  }
}
