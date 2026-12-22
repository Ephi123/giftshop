import { NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/access";
import { guardCity } from "../../../../lib/server/adminCities";
import { ensureSchema } from "../../../../lib/server/db";
import { reviewPackage } from "../../../../lib/server/shopPackages";
import { isUuid } from "../../../../lib/services";

// Admin → Shop owners: approve a shop owner's package, or send it back with a reason.

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const outside = await guardCity(access.session, "package", id);
  if (outside) return outside;
  const body = await request.json().catch(() => null) as { approve?: unknown; notApproved?: unknown; version?: unknown } | null;
  const version = typeof body?.version === "string" ? new Date(body.version) : null;
  if (!isUuid(id) || !version || Number.isNaN(version.getTime())) return NextResponse.json({ error: "Package not found." }, { status: 404 });
  const note = typeof body?.notApproved === "string" ? body.notApproved.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (body?.approve !== true && !note) return NextResponse.json({ error: "Tell the owner what to change." }, { status: 400 });
  try {
    await ensureSchema();
    const problem = await reviewPackage(id, version, body?.approve === true ? null : note);
    if (problem === "missing") return NextResponse.json({ error: "Package not found." }, { status: 404 });
    if (problem === "changed") return NextResponse.json({ error: "The owner changed this package just now. Look at it again." }, { status: 409 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    console.error("[mesbo] Shop package review could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The package could not be saved." }, { status: 500 });
  }
}
