import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf } from "../../../lib/server/adminCities";
import { ensureSchema } from "../../../lib/server/db";
import { listPackagesForReview } from "../../../lib/server/shopPackages";

// Admin → Shop owners: every shop owner's package, the ones waiting for approval first.

export async function GET() {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await listPackagesForReview(cityLimitOf(access.session)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Shop owners' packages could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The packages could not be loaded." }, { status: 500 });
  }
}
