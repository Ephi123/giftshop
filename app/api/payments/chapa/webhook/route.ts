import { NextResponse } from "next/server";
import { chapaWebhookSignatureOk } from "../../../../lib/server/chapa";
import { ensureSchema } from "../../../../lib/server/db";
import { confirmChapaPayment, siteOrigin } from "../../../../lib/server/payments";

// Chapa webhook (set this URL and a secret in the Chapa dashboard). The event
// only tells us which transaction to check; Chapa's verify API decides.
export async function POST(request: Request) {
  const raw = await request.text();
  if (!chapaWebhookSignatureOk(raw, request.headers)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }
  let event: { tx_ref?: string; trx_ref?: string; type?: string };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const txRef = event.tx_ref || event.trx_ref;
  if (!txRef || event.type === "Payout") return NextResponse.json({ received: true });
  try {
    await ensureSchema();
    const outcome = await confirmChapaPayment(String(txRef), siteOrigin(request));
    return NextResponse.json({ received: true, status: outcome });
  } catch (error) {
    console.error("[mesbo] Chapa webhook failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not process the event." }, { status: 500 });
  }
}
