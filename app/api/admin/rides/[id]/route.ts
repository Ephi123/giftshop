import { NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/access";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { assignRideDriver } from "../../../../lib/server/rides";

// Admin → an order's ride: where its driver is now (GET), and who drives it (PUT { driverId }).

const uuid = /^[0-9a-f-]{36}$/i;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!uuid.test(id)) return NextResponse.json({ error: "Ride not found." }, { status: 404 });
  await ensureSchema();
  const row = (await getDb().query<{ latitude: number | null; longitude: number | null; updated_at: Date | null }>(
    `SELECT positions.latitude, positions.longitude, positions.updated_at
       FROM service_rides rides LEFT JOIN delivery_positions positions ON positions.user_id = rides.driver_id
      WHERE rides.id = $1`,
    [id],
  )).rows[0];
  if (!row) return NextResponse.json({ error: "Ride not found." }, { status: 404 });
  return NextResponse.json({
    position: row.latitude !== null && row.longitude !== null && row.updated_at
      ? { latitude: row.latitude, longitude: row.longitude, at: row.updated_at.toISOString() } : null,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { driverId?: unknown } | null;
  const driverId = typeof body?.driverId === "string" && uuid.test(body.driverId) ? body.driverId : body?.driverId === null || body?.driverId === "" ? null : undefined;
  if (!uuid.test(id) || driverId === undefined) return NextResponse.json({ error: "Choose a driver." }, { status: 400 });
  try {
    await ensureSchema();
    const problem = await assignRideDriver(id, driverId);
    if (problem) return NextResponse.json({ error: problem }, { status: 409 });
    if (driverId) {
      await getDb().query(
        `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
         SELECT $1, rides.order_id, 'order_status_updated', 'You have a new ride: ' || orders.order_number || '. See it on your delivery page.'
           FROM service_rides rides JOIN orders ON orders.id = rides.order_id WHERE rides.id = $2`,
        [driverId, id],
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[mesbo] Ride driver could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The driver could not be saved." }, { status: 500 });
  }
}
