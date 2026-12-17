import { NextResponse } from "next/server";
import { checkProductInput } from "../../../lib/server/products";
import { listOwnerProducts, loadShopFees, requireShopOwner, saveOwnerProduct } from "../../../lib/server/shopOwners";
import { papersAccepted } from "../../../lib/server/trust";
import { policyAgreed, policyNeeded } from "../../../lib/server/sellerPolicy";

// A shop owner's own products: the list (with Mesob's service charge), and adding one.

export async function GET() {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  try {
    const [products, fees] = await Promise.all([listOwnerProducts(owner.ownerId), loadShopFees()]);
    return NextResponse.json(
      { businessName: owner.businessName, category: owner.category, fees, products },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[mesbo] Shop owner's products could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your products could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  if (!(await policyAgreed(owner.ownerId, "shop"))) return policyNeeded();
  if (!(await papersAccepted(owner.ownerId, "shop"))) {
    return NextResponse.json({ error: "Mesob needs to check your business licence and national ID before you can add products. Send them in the Papers tab." }, { status: 403 });
  }
  if (Number(request.headers.get("content-length") || 0) > 10_000_000) return NextResponse.json({ error: "These photos are too large together. Remove some, or save now and add the rest with Edit." }, { status: 413 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  // Their shop sells one kind of product, set by Mesob.
  const checked = checkProductInput(body && { ...body, category: owner.category });
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const problem = await saveOwnerProduct(owner.ownerId, owner.categoryId, checked.product, body?.isActive !== false);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    return NextResponse.json({ saved: true }, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Shop owner's product could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The product could not be saved." }, { status: 500 });
  }
}
