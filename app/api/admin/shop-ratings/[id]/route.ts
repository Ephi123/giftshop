import { NextResponse } from "next/server";
import { isUuid } from "../../../../lib/services";
import { requireAdmin } from "../../../../lib/server/access";
import { guardCity } from "../../../../lib/server/adminCities";
import { ensureSchema } from "../../../../lib/server/db";
import { setRatingHidden } from "../../../../lib/server/trust";

// Admin → Shop owners: hide a rating of a shop owner's product (rude, or not about it), or show it again.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const outside = await guardCity(access.session, "shopRating", id);
  if (outside) return outside;
  const body = await request.json().catch(() => null) as { hidden?: unknown } | null;
  if (!isUuid(id) || typeof body?.hidden !== "boolean") return NextResponse.json({ error: "Rating not found." }, { status: 404 });
  await ensureSchema();
  return (await setRatingHidden(id, body.hidden))
    ? NextResponse.json({ updated: true })
    : NextResponse.json({ error: "Rating not found." }, { status: 404 });
}
