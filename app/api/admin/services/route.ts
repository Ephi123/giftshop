import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf } from "../../../lib/server/adminCities";
import { ensureSchema } from "../../../lib/server/db";
import { listServicesForReview } from "../../../lib/server/services";

/** Services waiting for approval, with their photos. */
export async function GET() {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await listServicesForReview(cityLimitOf(access.session)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Services to approve could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The services could not be loaded." }, { status: 500 });
  }
}
