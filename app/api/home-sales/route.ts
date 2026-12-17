import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { loadHomeSales } from "../../lib/server/ownSales";

// GET: the shops' and services' sales Mesob chose for the top of the home page (anyone).

export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json(await loadHomeSales(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Home page sales could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The sales could not be loaded." }, { status: 500 });
  }
}
