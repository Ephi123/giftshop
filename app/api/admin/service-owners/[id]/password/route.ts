import { NextResponse } from "next/server";
import { isUuid } from "../../../../../lib/services";
import { requireRoles } from "../../../../../lib/server/access";
import { resetAccountPasswordByAdmin } from "../../../../../lib/server/accounts";
import { getDb } from "../../../../../lib/server/db";

// Admin → Services: a new temporary password for a service owner who lost theirs. They
// must choose their own the next time they sign in.

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("admin");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Service owner not found." }, { status: 404 });
  const body = await request.json().catch(() => null) as { password?: unknown } | null;
  const password = typeof body?.password === "string" && body.password !== "" ? body.password : undefined;
  if (body?.password !== undefined && body.password !== "" && typeof body.password !== "string") {
    return NextResponse.json({ error: "Choose a temporary password between 12 and 128 characters." }, { status: 400 });
  }
  try {
    // Only service owners here; the Users tab handles everyone else.
    const owner = await getDb().query(
      `SELECT 1 FROM service_owner_profiles owners
        WHERE owners.user_id = $1 AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = owners.user_id AND role = 'admin')`,
      [id],
    );
    if (!owner.rowCount) return NextResponse.json({ error: "Service owner not found." }, { status: 404 });
    const temporaryPassword = await resetAccountPasswordByAdmin(id, password);
    return NextResponse.json({ temporaryPassword });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/^(Choose |This account|The account)/.test(message)) return NextResponse.json({ error: message }, { status: 400 });
    console.error("[mesbo] Service owner password could not be changed:", message);
    return NextResponse.json({ error: "The password could not be changed." }, { status: 500 });
  }
}
