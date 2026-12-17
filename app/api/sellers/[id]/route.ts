import { NextResponse } from "next/server";
import { ensureSchema } from "../../../lib/server/db";
import { loadSellerDetails } from "../../../lib/server/sellers";
import { isUuid } from "../../../lib/services";

/** One seller's page, with everything they sell now. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    await ensureSchema();
    const seller = isUuid(id) ? await loadSellerDetails(id) : null;
    if (!seller) return NextResponse.json({ error: "This shop isn't open on Mesob." }, { status: 404 });
    return NextResponse.json(seller, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Seller could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The shops could not be loaded." }, { status: 500 });
  }
}
