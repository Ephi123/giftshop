import { NextResponse } from "next/server";
import { checkPercent, dealerLimits } from "../../../lib/dealers";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { listAdminDealers, listOwnersPromoCodes, listPromoCodes, loadDealerSettings, saveDealerSettings } from "../../../lib/server/dealers";

// Admin → Dealers. GET: dealers (applications first), the dealers' percents, Mesob's promo codes
// and owners' codes. PATCH { servicePercent, productPercent }: the percents.

export async function GET() {
  const access = await requireAdmin("dealers");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    const [dealers, settings, promoCodes, ownersCodes] = await Promise.all([listAdminDealers(), loadDealerSettings(), listPromoCodes("mesob", null), listOwnersPromoCodes()]);
    return NextResponse.json({ dealers, settings, promoCodes, ownersCodes }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Dealers could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Dealers could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireAdmin("dealers");
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { servicePercent?: unknown; productPercent?: unknown } | null;
  const servicePercent = checkPercent(body?.servicePercent, dealerLimits.servicePercent);
  const productPercent = checkPercent(body?.productPercent, dealerLimits.productPercent);
  if (servicePercent === null) return NextResponse.json({ error: "The share of Mesob's service charge is a percent from 0 to 100." }, { status: 400 });
  if (productPercent === null) return NextResponse.json({ error: "The share of Mesob's products is a percent from 0 to 50." }, { status: 400 });
  await ensureSchema();
  await saveDealerSettings({ servicePercent, productPercent });
  return NextResponse.json({ servicePercent, productPercent });
}
