import { NextResponse } from "next/server";
import { getDb } from "../../../../lib/server/db";
import { parsePackageInput } from "../../../../lib/server/packages";
import { requireShopOwner } from "../../../../lib/server/shopOwners";
import { removeOwnerPackage, saveOwnerPackage, showOwnerPackage } from "../../../../lib/server/shopPackages";
import { isUuid } from "../../../../lib/services";

// One of the shop owner's own packages. PATCH { active } shows or hides it; any other PATCH
// body replaces it, and Mesob checks it again. DELETE removes it.

type Context = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Package not found." }, { status: 404 });
const failed = (error: unknown) => {
  console.error("[mesbo] Shop owner's package could not be changed:", error instanceof Error ? error.message : error);
  return NextResponse.json({ error: "The package could not be saved." }, { status: 500 });
};

export async function PATCH(request: Request, context: Context) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  if (Number(request.headers.get("content-length") || 0) > 1_000_000) return NextResponse.json({ error: "This photo can't be used. Choose another one." }, { status: 413 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  try {
    if (body && Object.keys(body).length === 1 && typeof body.active === "boolean") {
      return (await showOwnerPackage(owner.ownerId, id, body.active)) ? NextResponse.json({ saved: true }) : notFound();
    }
    const checked = await parsePackageInput(getDb(), body, owner.ownerId);
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    return (await saveOwnerPackage(owner.ownerId, checked.input, id)) ? NextResponse.json({ saved: true }) : notFound();
  } catch (error) {
    return failed(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  try {
    return (await removeOwnerPackage(owner.ownerId, id)) ? NextResponse.json({ deleted: true }) : notFound();
  } catch (error) {
    return failed(error);
  }
}
