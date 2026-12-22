import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf } from "../../../lib/server/adminCities";
import { ensureSchema } from "../../../lib/server/db";
import { listShopProductsForReview } from "../../../lib/server/shopOwners";

// Admin → Shop owners: the products waiting for approval.

export async function GET() {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await listShopProductsForReview(cityLimitOf(access.session)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Shop products for review could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Products could not be loaded." }, { status: 500 });
  }
}
