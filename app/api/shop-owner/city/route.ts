import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { requireShopOwner } from "../../../lib/server/shopOwners";

// The delivery city the owner's shop is in. Customers in that city see its products first, and
// the admins of that city look after the shop.

export async function GET() {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  await ensureSchema();
  const result = await getDb().query<{ cityId: string | null }>(
    "SELECT city_id::text AS \"cityId\" FROM shop_owner_profiles WHERE user_id = $1", [owner.ownerId],
  );
  return NextResponse.json({ cityId: result.rows[0]?.cityId ?? null }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  const body = await request.json().catch(() => null) as { cityId?: unknown } | null;
  const cityId = body?.cityId;
  if (typeof cityId !== "string" || !/^[0-9a-f-]{36}$/i.test(cityId)) {
    return NextResponse.json({ error: "Choose the city your shop is in." }, { status: 400 });
  }
  await ensureSchema();
  const result = await getDb().query(
    `UPDATE shop_owner_profiles SET city_id = cities.id
       FROM delivery_cities cities
      WHERE shop_owner_profiles.user_id = $1 AND cities.id = $2 AND cities.active
      RETURNING shop_owner_profiles.user_id`,
    [owner.ownerId, cityId],
  );
  if (!result.rowCount) return NextResponse.json({ error: "Mesob doesn't deliver in that city now. Choose another." }, { status: 400 });
  return NextResponse.json({ cityId });
}
