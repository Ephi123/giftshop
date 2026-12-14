import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { listReports } from "../../../lib/server/trust";

// Admin → Reports: customers' reports on shop owners and service owners, open ones first.
export async function GET() {
  const access = await requireAdmin("reports");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await listReports(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Reports could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Reports could not be loaded." }, { status: 500 });
  }
}
