import { NextResponse } from "next/server";
import { isUuid } from "../../../../lib/services";
import { requireRoles } from "../../../../lib/server/access";
import { getDb } from "../../../../lib/server/db";

/** Hides a service from customers, or shows it again. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("admin");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { hidden?: unknown } | null;
  if (!isUuid(id) || typeof body?.hidden !== "boolean") return NextResponse.json({ error: "Service not found." }, { status: 404 });
  try {
    const result = await getDb().query("UPDATE services SET hidden_by_admin = $2 WHERE id = $1 AND removed_at IS NULL", [id, body.hidden]);
    if (!result.rowCount) return NextResponse.json({ error: "Service not found." }, { status: 404 });
    return NextResponse.json({ updated: true });
  } catch {
    return NextResponse.json({ error: "The service could not be saved." }, { status: 500 });
  }
}
