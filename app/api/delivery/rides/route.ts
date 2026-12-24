import { NextResponse } from "next/server";
import { requireRoles } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { driverRides } from "../../../lib/server/rides";

// A driver's rides still to give.
export async function GET() {
  const access = await requireRoles("delivery");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await driverRides(access.session.user.id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Rides could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your rides could not be loaded." }, { status: 500 });
  }
}
