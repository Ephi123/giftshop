import { NextResponse } from "next/server";
import { loadLiveLook } from "../../lib/server/homeLooks";

// The home page's live look, or null for the built-in one (anyone).

export async function GET() {
  try {
    return NextResponse.json({ look: await loadLiveLook() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Home look could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ look: null });
  }
}
