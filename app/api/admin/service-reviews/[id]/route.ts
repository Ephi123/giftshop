import { NextResponse } from "next/server";
import { notifyUser } from "../../../../lib/server/notify";
import { isUuid } from "../../../../lib/services";
import { requireAdmin } from "../../../../lib/server/access";
import { guardCity } from "../../../../lib/server/adminCities";
import { getDb } from "../../../../lib/server/db";

/** Hides a rating (by its booking) from customers, or shows it again. A hidden one doesn't count. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const outside = await guardCity(access.session, "serviceReview", id);
  if (outside) return outside;
  const body = await request.json().catch(() => null) as { hidden?: unknown } | null;
  if (!isUuid(id) || typeof body?.hidden !== "boolean") return NextResponse.json({ error: "Rating not found." }, { status: 404 });
  try {
    const result = await getDb().query<{ owner_id: string | null; service_name: string }>(
      "UPDATE service_bookings SET review_hidden = $2 WHERE id = $1 AND stars IS NOT NULL RETURNING owner_id::text, service_name", [id, body.hidden],
    );
    const row = result.rows[0];
    if (!row) return NextResponse.json({ error: "Rating not found." }, { status: 404 });
    if (row.owner_id) {
      await notifyUser(row.owner_id, "rating_hidden", body.hidden
        ? `Mesob hid a rating of ${row.service_name}; customers no longer see it.`
        : `Mesob showed a rating of ${row.service_name} again.`);
    }
    return NextResponse.json({ updated: true });
  } catch {
    return NextResponse.json({ error: "The rating could not be saved." }, { status: 500 });
  }
}
