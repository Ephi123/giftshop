import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { pricingFor } from "../../lib/server/pricing";
import { chapaConfigured } from "../../lib/server/chapa";

// The buyer's currency: ETB in Ethiopia, USD (at the NBE rate) elsewhere.
export async function GET(request: Request) {
  await ensureSchema().catch(() => undefined);
  const pricing = await pricingFor(request.headers);
  return NextResponse.json({ ...pricing, onlinePayment: chapaConfigured() }, { headers: { "Cache-Control": "private, no-store", Vary: "*" } });
}
