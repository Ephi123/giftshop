import { NextResponse } from "next/server";
import { normalizeGiftCode } from "../../../lib/giftCode";
import { ensureSchema } from "../../../lib/server/db";
import { confirmPickup, rideForBooking } from "../../../lib/server/rides";

// The recipient's ride, from their booking page (/s/<service code>): see it, and pin where to be
// picked up. The service code is what they were texted; it's the key to their booking.

const codeOf = async (context: { params: Promise<{ code: string }> }) => normalizeGiftCode((await context.params).code);

export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  const code = await codeOf(context);
  if (!code) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  await ensureSchema();
  const found = await rideForBooking(code);
  if (!found) return NextResponse.json({ ride: null }, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({
    ride: found.ride,
    maxKm: Number(found.row.max_km),
    service: { name: found.row.business_name, latitude: found.row.service_latitude, longitude: found.row.service_longitude, startsAt: found.row.starts_at.toISOString() },
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const code = await codeOf(context);
  if (!code) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const body = await request.json().catch(() => null) as { latitude?: unknown; longitude?: unknown; address?: unknown } | null;
  const latitude = Number(body?.latitude);
  const longitude = Number(body?.longitude);
  const address = typeof body?.address === "string" ? body.address.trim().slice(0, 200) : "";
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return NextResponse.json({ error: "Put the pin where you'll be waiting." }, { status: 400 });
  }
  if (address.length < 3) return NextResponse.json({ error: "Write a few words the driver can find you by: a landmark, a gate colour." }, { status: 400 });
  try {
    await ensureSchema();
    const result = await confirmPickup(code, { latitude, longitude, address });
    if (typeof result === "string") return NextResponse.json({ error: result }, { status: 409 });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[mesbo] Ride pickup couldn't be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The pickup spot couldn't be saved. Please try again." }, { status: 500 });
  }
}
