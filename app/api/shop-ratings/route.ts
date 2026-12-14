import { NextResponse } from "next/server";
import { isUuid } from "../../lib/services";
import { checkRating } from "../../lib/trust";
import { requireRoles } from "../../lib/server/access";
import { ensureSchema } from "../../lib/server/db";
import { productRatings, rateShopProduct } from "../../lib/server/trust";

// Ratings of shop owners' products: anyone can read them (?productId=…); the buyer gives one
// from a delivered order, and can change it.

export async function GET(request: Request) {
  const productId = new URL(request.url).searchParams.get("productId");
  if (!isUuid(productId)) return NextResponse.json({ error: "Product not found." }, { status: 404 });
  try {
    await ensureSchema();
    return NextResponse.json(await productRatings(productId));
  } catch (error) {
    console.error("[mesbo] Ratings could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Ratings could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireRoles("customer");
  if (!access.ok) return access.response;
  const checked = checkRating(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    await ensureSchema();
    const problem = await rateShopProduct(access.session.user.id, checked);
    if (problem) return NextResponse.json({ error: problem.error }, { status: problem.status });
    return NextResponse.json({ rated: true });
  } catch (error) {
    console.error("[mesbo] Rating could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your rating could not be saved. Please try again." }, { status: 500 });
  }
}
