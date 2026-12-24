import { NextResponse } from "next/server";
import { checkRideClasses, isRideClass } from "../../../lib/rides";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadRideClasses, saveRideClasses } from "../../../lib/server/rides";

// Admin: the ride classes (fares, how far a pickup may be, on or off) and which delivery people
// have a car for rides, of which class.

type Driver = { id: string; name: string; phone: string | null; active: boolean; vehicleClass: string | null; vehicleNote: string | null };

export async function GET() {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    const drivers = await getDb().query<Driver>(
      `SELECT profiles.user_id::text AS id, users.display_name AS name, contacts.phone_e164 AS phone, profiles.active,
              profiles.vehicle_class AS "vehicleClass", profiles.vehicle_note AS "vehicleNote"
         FROM delivery_profiles profiles JOIN app_users users ON users.id = profiles.user_id
         LEFT JOIN customer_profiles contacts ON contacts.user_id = profiles.user_id
        ORDER BY profiles.active DESC, users.display_name`,
    );
    return NextResponse.json({ classes: await loadRideClasses(), drivers: drivers.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Ride settings could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Ride settings could not be loaded." }, { status: 500 });
  }
}

/** { classes }: the fares (Charges & shipping, settings access). */
export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { classes?: unknown } | null;
  const classes = checkRideClasses(body?.classes);
  if ("error" in classes) return NextResponse.json({ error: classes.error }, { status: 400 });
  try {
    await ensureSchema();
    await saveRideClasses(classes);
    return NextResponse.json({ classes: await loadRideClasses() });
  } catch (error) {
    console.error("[mesbo] Ride classes could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Ride classes could not be saved." }, { status: 500 });
  }
}

/** { driverId, vehicleClass (or null: no car), vehicleNote }: a delivery person's car for rides. */
export async function PATCH(request: Request) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { driverId?: unknown; vehicleClass?: unknown; vehicleNote?: unknown } | null;
  const driverId = typeof body?.driverId === "string" && /^[0-9a-f-]{36}$/i.test(body.driverId) ? body.driverId : "";
  const vehicleClass = body?.vehicleClass === null || body?.vehicleClass === "" ? null : body?.vehicleClass;
  if (!driverId || (vehicleClass !== null && !isRideClass(vehicleClass))) return NextResponse.json({ error: "Choose a delivery person and a car class." }, { status: 400 });
  const note = typeof body?.vehicleNote === "string" ? body.vehicleNote.trim().slice(0, 80) : "";
  try {
    await ensureSchema();
    const updated = await getDb().query(
      "UPDATE delivery_profiles SET vehicle_class = $2, vehicle_note = $3 WHERE user_id = $1",
      [driverId, vehicleClass, vehicleClass ? note || null : null],
    );
    if (!updated.rowCount) return NextResponse.json({ error: "Delivery person not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[mesbo] Driver's car could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The car could not be saved." }, { status: 500 });
  }
}
