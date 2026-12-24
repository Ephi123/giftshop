import { NextResponse } from "next/server";
import { ensureSchema } from "../../../lib/server/db";
import { loadRideOffers } from "../../../lib/server/rides";

// The ride classes customers can add to a booked service, with their fares.
export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json(await loadRideOffers(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Ride classes could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json([], { status: 200 });
  }
}
