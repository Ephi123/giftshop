import { NextResponse } from "next/server";
import { requireRoles } from "./access";
import { ensureSchema, getDb } from "./db";

/** The signed-in service owner, or the answer to send back. */
export async function requireServiceOwner(): Promise<
  { ok: true; ownerId: string; businessName: string; serviceType: string } | { ok: false; response: NextResponse }
> {
  const access = await requireRoles("service_owner");
  if (!access.ok) return access;
  await ensureSchema();
  const result = await getDb().query<{ businessName: string; serviceType: string }>(
    `SELECT business_name AS "businessName", service_type AS "serviceType" FROM service_owner_profiles WHERE user_id = $1 AND active`,
    [access.session.user.id],
  );
  if (!result.rows[0]) {
    return { ok: false, response: NextResponse.json({ error: "Your service account is turned off. Contact Mesbo." }, { status: 403 }) };
  }
  return { ok: true, ownerId: access.session.user.id, ...result.rows[0] };
}
