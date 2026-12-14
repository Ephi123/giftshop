import { NextResponse } from "next/server";
import { loadShopDashboard, requireShopOwner } from "../../../lib/server/shopOwners";
import { ownerRatings } from "../../../lib/server/trust";

// A shop owner's sales: totals, every day of the last 30, best sellers, when people buy, and
// what buyers said about their products.

export async function GET() {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  try {
    const [dashboard, ratings] = await Promise.all([loadShopDashboard(owner), ownerRatings(owner.ownerId)]);
    return NextResponse.json({ ...dashboard, ...ratings }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Shop dashboard could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your sales could not be loaded." }, { status: 500 });
  }
}
