import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { loadShopFees } from "../../lib/server/shopOwners";
import { loadServiceFees } from "../../lib/server/services";
import { loadKeepsakeTiers } from "../../lib/server/keepsake";

// GET: Mesob's charge bands, for the bag and checkout (anyone): products (worked out once on
// the bag's products and packages) and services (on the booked service's price). The admin
// changes them in Admin → Charges & shipping. keepsake: the epoxy QR keepsake's steps, for a gift with a message.

export async function GET() {
  try {
    await ensureSchema();
    const [products, services, keepsake] = await Promise.all([loadShopFees(), loadServiceFees(), loadKeepsakeTiers()]);
    return NextResponse.json({ products, services, keepsake }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Mesob's service charge could not be loaded." }, { status: 500 });
  }
}
