import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { createDeliveryAccount } from "../../../lib/server/accounts";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { allowedInCities, cityLimitOf, driverInCities, outsideCities } from "../../../lib/server/adminCities";

const uuid = /^[0-9a-f-]{36}$/i;

/** The city asked for, checked against the admin's cities: a city admin's driver works in one of theirs. */
async function chooseCity(asked: unknown, cities: string[] | null): Promise<{ ok: true; cityId: string | null } | { ok: false; error: string }> {
  if (asked === undefined || asked === null || asked === "") {
    return cities?.length === 1 ? { ok: true, cityId: cities[0] } : cities ? { ok: false, error: "Choose the city this delivery person works in." } : { ok: true, cityId: null };
  }
  if (typeof asked !== "string" || !uuid.test(asked)) return { ok: false, error: "Choose a delivery city." };
  if (cities && !cities.includes(asked)) return { ok: false, error: outsideCities };
  await ensureSchema();
  const found = await getDb().query("SELECT 1 FROM delivery_cities WHERE id = $1", [asked]);
  return found.rowCount ? { ok: true, cityId: asked } : { ok: false, error: "That delivery city no longer exists." };
}

export async function POST(request: Request) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body !== "object" || body === null ||
    !("name" in body) || typeof body.name !== "string" ||
    !("email" in body) || typeof body.email !== "string" ||
    !("phone" in body) || typeof body.phone !== "string" ||
    !("password" in body) || typeof body.password !== "string"
  ) {
    return NextResponse.json({ error: "Name, email, phone, and a temporary password are required." }, { status: 400 });
  }
  const city = await chooseCity("cityId" in body ? body.cityId : undefined, cityLimitOf(access.session));
  if (!city.ok) return NextResponse.json({ error: city.error }, { status: 400 });
  try {
    const account = await createDeliveryAccount(body.name, body.email, body.phone, body.password);
    if (city.cityId) await getDb().query("UPDATE delivery_profiles SET city_id = $2 WHERE user_id = $1", [account.id, city.cityId]);
    return NextResponse.json({ created: true, account }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Enter ") || message.startsWith("Choose ") || message.startsWith("Use a different")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    if (message.startsWith("An account already uses")) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    return NextResponse.json({ error: "The delivery account could not be created." }, { status: 500 });
  }
}

export async function GET() {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  // An admin limited to cities sees the delivery people working there.
  const cities = cityLimitOf(access.session);
  try {
    await ensureSchema();
    const result = await getDb().query(
      `SELECT users.id::text, users.display_name AS name, profiles.phone_e164 AS phone,
              profiles.active, profiles.city_id::text AS "cityId"
         FROM delivery_profiles profiles
         JOIN app_users users ON users.id = profiles.user_id
         JOIN user_roles ON user_roles.user_id = profiles.user_id
        WHERE user_roles.role = 'delivery' ${cities ? "AND profiles.city_id = ANY($1::uuid[])" : ""}
        ORDER BY profiles.active, users.display_name`,
      cities ? [cities] : [],
    );
    return NextResponse.json(result.rows);
  } catch {
    return NextResponse.json({ error: "Delivery people could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body !== "object" || body === null ||
    !("userId" in body) || typeof body.userId !== "string" ||
    !uuid.test(body.userId) ||
    !("active" in body) || typeof body.active !== "boolean"
  ) {
    return NextResponse.json({ error: "A delivery person and approval state are required." }, { status: 400 });
  }
  const cities = cityLimitOf(access.session);
  if (!(await allowedInCities(cities, driverInCities("$1::uuid", "$2"), body.userId))) {
    return NextResponse.json({ error: outsideCities }, { status: 403 });
  }
  // The city they work in can change too.
  const city = "cityId" in body ? await chooseCity(body.cityId, cities) : null;
  if (city && !city.ok) return NextResponse.json({ error: city.error }, { status: 400 });
  try {
    const result = await getDb().query(
      `UPDATE delivery_profiles SET active = $2${city ? ", city_id = $3" : ""}
        WHERE user_id = $1 RETURNING user_id`,
      city ? [body.userId, body.active, city.cityId] : [body.userId, body.active],
    );
    if (!result.rowCount) {
      return NextResponse.json({ error: "Delivery application not found." }, { status: 404 });
    }
    return NextResponse.json({ updated: true });
  } catch {
    return NextResponse.json({ error: "The delivery approval could not be saved." }, { status: 500 });
  }
}
