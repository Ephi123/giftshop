import { NextResponse } from "next/server";
import { isUuid } from "../../../../lib/services";
import { checkStock } from "../../../../lib/shopOwners";
import { checkProductInput } from "../../../../lib/server/products";
import { removeOwnerProduct, requireShopOwner, saveOwnerProduct, updateOwnerProduct } from "../../../../lib/server/shopOwners";

// One of the owner's products: change it (checked by Mesob again), change its stock or
// whether it is shown (not checked), or take it out of the shop.

const notFound = () => NextResponse.json({ error: "This product no longer exists." }, { status: 404 });

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  if (Number(request.headers.get("content-length") || 0) > 10_000_000) return NextResponse.json({ error: "These photos are too large together. Remove some, or save now and add the rest with Edit." }, { status: 413 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  // Their shop sells one kind of product, set by Mesob.
  const checked = checkProductInput(body && { ...body, category: owner.category });
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const problem = await saveOwnerProduct(owner.ownerId, owner.categoryId, checked.product, body?.isActive !== false, id);
    if (problem) return NextResponse.json({ error: problem }, { status: 404 });
    return NextResponse.json({ saved: true });
  } catch (error) {
    console.error("[mesbo] Shop owner's product could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The product could not be saved." }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { stock?: unknown; isActive?: unknown } | null;
  if (!isUuid(id) || !body) return notFound();
  const stock = body.stock === undefined ? undefined : checkStock(body.stock, true);
  if (stock === null) return NextResponse.json({ error: "Enter how many you have: a whole number, 0 or more." }, { status: 400 });
  const isActive = typeof body.isActive === "boolean" ? body.isActive : undefined;
  if (stock === undefined && isActive === undefined) return notFound();
  try {
    return await updateOwnerProduct(owner.ownerId, id, { stock, isActive }) ? NextResponse.json({ updated: true }) : notFound();
  } catch (error) {
    console.error("[mesbo] Shop owner's stock could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The product could not be saved." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  try {
    return await removeOwnerProduct(owner.ownerId, id) ? NextResponse.json({ removed: true }) : notFound();
  } catch (error) {
    console.error("[mesbo] Shop owner's product could not be removed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The product could not be removed." }, { status: 500 });
  }
}
