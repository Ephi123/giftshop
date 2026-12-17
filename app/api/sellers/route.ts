import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { listSellers } from "../../lib/server/sellers";

export const dynamic = "force-dynamic";

/** Every shop and service business customers can buy from. */
export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json(await listSellers(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Sellers could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The shops could not be loaded." }, { status: 500 });
  }
}
