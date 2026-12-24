import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { loadShopFees } from "../../lib/server/shopOwners";
import { loadServiceFees } from "../../lib/server/services";
import { loadKeepsakeTiers } from "../../lib/server/keepsake";
import { loadSpendDiscount } from "../../lib/server/spendDiscount";

// GET: Mesob's charge bands, for the bag and checkout (anyone): products (worked out once on
// the bag's products and packages) and services (on the booked service's price). The admin
// changes them in Admin → Charges & shipping. keepsake: the epoxy QR keepsake's steps, for a gift with a message.
// spend: the spend discount's steps (spend enough, get a percent off).

export async function GET() {
  try {
    await ensureSchema();
    const [products, services, keepsake, spend] = await Promise.all([loadShopFees(), loadServiceFees(), loadKeepsakeTiers(), loadSpendDiscount()]);
    return NextResponse.json({ products, services, keepsake, spend }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Mesob's service charge could not be loaded." }, { status: 500 });
  }
}
