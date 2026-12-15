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
  const result = await getDb().query<{ businessName: string; serviceType: string; active: boolean; offReason: string | null }>(
    `SELECT business_name AS "businessName", service_type AS "serviceType", active, off_reason AS "offReason"
       FROM service_owner_profiles WHERE user_id = $1`,
    [access.session.user.id],
  );
  const owner = result.rows[0];
  if (!owner?.active) {
    const error = owner?.offReason
      ? `Your service account is turned off: ${owner.offReason} Contact Mesob.`
      : "Your service account is turned off. Contact Mesob.";
    return { ok: false, response: NextResponse.json({ error }, { status: 403 }) };
  }
  return { ok: true, ownerId: access.session.user.id, businessName: owner.businessName, serviceType: owner.serviceType };
}
