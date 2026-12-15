import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { loadShopFees } from "../../lib/server/shopOwners";
import { loadServiceFees } from "../../lib/server/services";

// GET: Mesbo's charge bands, for the bag and checkout (anyone): products (worked out once on
// the bag's products and packages) and services (on the booked service's price). The admin
// changes them in Admin → Charges & shipping.

export async function GET() {
  try {
    await ensureSchema();
    const [products, services] = await Promise.all([loadShopFees(), loadServiceFees()]);
    return NextResponse.json({ products, services }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Mesbo's service charge could not be loaded." }, { status: 500 });
  }
}
