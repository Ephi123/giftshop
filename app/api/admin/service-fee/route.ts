import { NextResponse } from "next/server";
import { notifyOwners } from "../../../lib/server/notify";
import { checkShopFees } from "../../../lib/shopOwners";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { loadServiceFees, saveServiceFees } from "../../../lib/server/services";

// Admin → Charges & shipping: Mesbo's charge on a booked service, by band of the service's price.
// Services show the owner's price; the charge is added at checkout. Bookings made keep theirs.

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await loadServiceFees());
  } catch (error) {
    console.error("[mesbo] Service charge could not be loaded:", error instanceof Error ? error.message : error);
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
    await saveServiceFees(fees);
    const birr = (amount: number) => amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
    await notifyOwners("service", "fees_changed", `Mesbo changed its charge on services: ${birr(fees.lowFee)} birr below ${birr(fees.lowLimit)} birr, ${fees.servicePercent}% from ${birr(fees.lowLimit)} to ${birr(fees.highLimit)} birr, ${birr(fees.highFee)} birr above, added at checkout. Customers see your own price, and you still get it.`);
    return NextResponse.json(fees);
  } catch (error) {
    console.error("[mesbo] Service charge could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Mesbo's service charge could not be saved." }, { status: 500 });
  }
}
