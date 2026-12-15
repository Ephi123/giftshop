import { NextResponse } from "next/server";
import { notifyOwners } from "../../../lib/server/notify";
import { checkShopFees } from "../../../lib/shopOwners";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { loadShopFees, saveShopFees } from "../../../lib/server/shopOwners";

// Admin → Charges & shipping: Mesbo's service charge, worked out once on the bag's products and packages by band
// (shipping is by distance at checkout). Products show their own price; orders keep their charge.

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await loadShopFees());
  } catch (error) {
    console.error("[mesbo] Shop fees could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Mesbo's service charge could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const fees = checkShopFees(await request.json().catch(() => null));
  if ("error" in fees) return NextResponse.json({ error: fees.error }, { status: 400 });
  try {
    await ensureSchema();
    await saveShopFees(fees);
    const birr = (amount: number) => amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
    await notifyOwners("shop", "fees_changed", `Mesbo changed its service charge: ${birr(fees.lowFee)} birr below ${birr(fees.lowLimit)} birr, ${fees.servicePercent}% from ${birr(fees.lowLimit)} to ${birr(fees.highLimit)} birr, ${birr(fees.highFee)} birr above, worked out once on each customer's whole bag. Customers see your own price, and you still get it.`);
    return NextResponse.json(fees);
  } catch (error) {
    console.error("[mesbo] Shop fees could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Mesbo's service charge could not be saved." }, { status: 500 });
  }
}
