import { NextResponse } from "next/server";
import { answerRemoveSale, answerSaveSale, loadOwnerSale } from "../../../lib/server/ownSales";
import { requireShopOwner } from "../../../lib/server/shopOwners";

// A shop owner's own sale on their products and packages.

export async function GET() {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  try {
    return NextResponse.json(await loadOwnerSale(owner.ownerId, "shop"), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Shop owner's sale could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your sale could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const owner = await requireShopOwner();
  return owner.ok ? answerSaveSale(request, owner.ownerId, "shop") : owner.response;
}

export async function DELETE() {
  const owner = await requireShopOwner();
  return owner.ok ? answerRemoveSale(owner.ownerId, "shop") : owner.response;
}
