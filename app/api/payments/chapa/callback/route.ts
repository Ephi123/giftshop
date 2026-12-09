import { NextResponse } from "next/server";
import { ensureSchema } from "../../../../lib/server/db";
import { confirmChapaPayment, siteOrigin } from "../../../../lib/server/payments";

// Chapa calls this (GET) when a payment finishes: ?trx_ref=…&ref_id=…&status=…
// Nothing in the request is trusted: the payment is checked with Chapa's verify API.
async function handle(request: Request, txRef: string | null) {
  if (!txRef || !/^[A-Za-z0-9_.-]{6,100}$/.test(txRef)) {
    return NextResponse.json({ error: "Missing transaction reference." }, { status: 400 });
  }
  try {
    await ensureSchema();
    const outcome = await confirmChapaPayment(txRef, siteOrigin(request));
    return NextResponse.json({ received: true, status: outcome });
  } catch (error) {
    console.error("[mesbo] Chapa callback failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not confirm the payment yet." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return handle(request, params.get("trx_ref") || params.get("tx_ref"));
}

export async function POST(request: Request) {
  const params = new URL(request.url).searchParams;
  const body = await request.json().catch(() => ({})) as { trx_ref?: string; tx_ref?: string };
  return handle(request, body.trx_ref || body.tx_ref || params.get("trx_ref") || params.get("tx_ref"));
}
