import { NextResponse } from "next/server";
import { notifyOwners } from "../../../lib/server/notify";
import { checkAdminFee } from "../../../lib/services";
import { requireAdmin } from "../../../lib/server/access";
import { loadServiceFee, saveServiceFee } from "../../../lib/server/services";

// Admin → Services: what Mesbo adds to every service's price. Changing it changes every
// service's price at once; bookings already made keep what they paid.

export async function GET() {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  try {
    return NextResponse.json({ adminFee: await loadServiceFee() });
  } catch (error) {
    console.error("[mesbo] Service fee could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Mesbo's amount could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { adminFee?: unknown } | null;
  const fee = checkAdminFee(body?.adminFee);
  if (fee === null) return NextResponse.json({ error: "Enter what Mesbo adds in birr: 0 or more." }, { status: 400 });
  try {
    await saveServiceFee(fee);
    await notifyOwners("service", "fees_changed", `Mesbo now adds ${fee.toLocaleString("en-US", { maximumFractionDigits: 2 })} birr to every service. Customers pay your price plus that; you still get your own price.`);
    return NextResponse.json({ adminFee: fee });
  } catch (error) {
    console.error("[mesbo] Service fee could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Mesbo's amount could not be saved." }, { status: 500 });
  }
}
