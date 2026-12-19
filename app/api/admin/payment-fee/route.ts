import { NextResponse } from "next/server";
import { checkChapaFee } from "../../../lib/paymentMethods";
import { requireAdmin } from "../../../lib/server/access";
import { chapaConfigured } from "../../../lib/server/chapa";
import { ensureSchema } from "../../../lib/server/db";
import { loadChapaFeePercent, saveChapaFeePercent } from "../../../lib/server/payments";
import { payoConfigured } from "../../../lib/server/payo";

// Admin → Charges & shipping: the fee customers in Ethiopia pay when they choose Chapa over Payo.
// Orders already placed keep theirs.

async function answer() {
  return NextResponse.json({ percent: await loadChapaFeePercent(), payo: payoConfigured(), chapa: chapaConfigured() });
}

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return await answer();
  } catch (error) {
    console.error("[mesbo] Chapa fee could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Chapa's fee could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const checked = checkChapaFee(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    await ensureSchema();
    await saveChapaFeePercent(checked.percent);
    return await answer();
  } catch (error) {
    console.error("[mesbo] Chapa fee could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Chapa's fee could not be saved." }, { status: 500 });
  }
}
