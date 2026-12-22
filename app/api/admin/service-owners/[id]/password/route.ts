import { NextResponse } from "next/server";
import { notifyUser } from "../../../../../lib/server/notify";
import { isUuid } from "../../../../../lib/services";
import { requireAdmin } from "../../../../../lib/server/access";
import { guardCity } from "../../../../../lib/server/adminCities";
import { resetAccountPasswordByAdmin } from "../../../../../lib/server/accounts";
import { getDb } from "../../../../../lib/server/db";

// Admin → Services: resets a service owner's password. The shop makes a new temporary one,
// shown once to the admin; the owner must choose their own the next time they sign in.

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const outside = await guardCity(access.session, "serviceOwner", id);
  if (outside) return outside;
  if (!isUuid(id)) return NextResponse.json({ error: "Service owner not found." }, { status: 404 });
  try {
    // Only service owners here; the Users tab handles everyone else.
    const owner = await getDb().query(
      `SELECT 1 FROM service_owner_profiles owners
        WHERE owners.user_id = $1 AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = owners.user_id AND role = 'admin')`,
      [id],
    );
    if (!owner.rowCount) return NextResponse.json({ error: "Service owner not found." }, { status: 404 });
    const temporaryPassword = await resetAccountPasswordByAdmin(id);
    await notifyUser(id, "password_reset", "Mesob reset your password. Sign in with the temporary password Mesob gave you, then choose your own.").catch(() => undefined);
    return NextResponse.json({ temporaryPassword });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/^(This account|The account)/.test(message)) return NextResponse.json({ error: message }, { status: 400 });
    console.error("[mesbo] Service owner password could not be reset:", message);
    return NextResponse.json({ error: "The password could not be reset." }, { status: 500 });
  }
}
