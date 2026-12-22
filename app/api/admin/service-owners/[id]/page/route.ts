import { NextResponse } from "next/server";
import { requireAdmin } from "../../../../../lib/server/access";
import { guardCity } from "../../../../../lib/server/adminCities";
import { ensureSchema } from "../../../../../lib/server/db";
import { clearSellerPage } from "../../../../../lib/server/sellers";
import { isUuid } from "../../../../../lib/services";

/** Takes the owner's pictures and description off their public page, and tells them. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const outside = await guardCity(access.session, "serviceOwner", id);
  if (outside) return outside;
  await ensureSchema();
  return isUuid(id) && await clearSellerPage(id, "service")
    ? NextResponse.json({ cleared: true })
    : NextResponse.json({ error: "This owner no longer exists." }, { status: 404 });
}
