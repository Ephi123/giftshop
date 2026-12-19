import { NextResponse } from "next/server";
import { ensureSchema } from "../../../../lib/server/db";
import { confirmPayoPayment, siteOrigin } from "../../../../lib/server/payments";
import { payoSignatureOk, readPayoEvent } from "../../../../lib/server/payo";

// Payo calls this when a customer's payment is approved (or rejected). Only a correctly signed
// call is believed, and only for the amount Mesob asked for. Payo retries for 24 hours until it
// gets a 2xx answer.
export async function POST(request: Request) {
  const raw = await request.text();
  if (!payoSignatureOk(raw, request.headers)) {
    console.error("[mesbo] Payo webhook refused: the signature doesn't match. Check PAYO_WEBHOOK_SECRET.");
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }
  let event;
  try {
    event = readPayoEvent(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!event.orderId) return NextResponse.json({ received: true });
  try {
    await ensureSchema();
    const outcome = await confirmPayoPayment(event.orderId, event, siteOrigin(request));
    return NextResponse.json({ received: true, status: outcome });
  } catch (error) {
    console.error("[mesbo] Payo webhook failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not process the event." }, { status: 500 });
  }
}
