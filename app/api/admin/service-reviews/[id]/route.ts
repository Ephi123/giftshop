import { NextResponse } from "next/server";
import { isUuid } from "../../../../lib/services";
import { requireRoles } from "../../../../lib/server/access";
import { getDb } from "../../../../lib/server/db";

/** Hides a rating (by its booking) from customers, or shows it again. A hidden one doesn't count. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("admin");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { hidden?: unknown } | null;
  if (!isUuid(id) || typeof body?.hidden !== "boolean") return NextResponse.json({ error: "Rating not found." }, { status: 404 });
  try {
    const result = await getDb().query("UPDATE service_bookings SET review_hidden = $2 WHERE id = $1 AND stars IS NOT NULL", [id, body.hidden]);
    if (!result.rowCount) return NextResponse.json({ error: "Rating not found." }, { status: 404 });
    return NextResponse.json({ updated: true });
  } catch {
    return NextResponse.json({ error: "The rating could not be saved." }, { status: 500 });
  }
}
