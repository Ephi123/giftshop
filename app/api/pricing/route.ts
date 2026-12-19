import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { paymentOptions } from "../../lib/server/payments";
import { pricingFor } from "../../lib/server/pricing";

// The buyer's currency (ETB in Ethiopia, USD at the NBE rate elsewhere) and how they can pay:
// Payo, or Chapa with its fee, in Ethiopia; Chapa abroad.
export async function GET(request: Request) {
  await ensureSchema().catch(() => undefined);
  const pricing = await pricingFor(request.headers);
  const payment = await paymentOptions(pricing).catch(() => ({ local: false, methods: [], chapaFeePercent: 0 }));
  return NextResponse.json(
    { ...pricing, onlinePayment: payment.methods.length > 0, paymentMethods: payment.methods, chapaFeePercent: payment.chapaFeePercent },
    { headers: { "Cache-Control": "private, no-store", Vary: "*" } },
  );
}
