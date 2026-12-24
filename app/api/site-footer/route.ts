import { NextResponse } from "next/server";
import { loadFooter } from "../../lib/server/siteFooter";

// The footer for the shop pages (public).
export async function GET() {
  try {
    return NextResponse.json(await loadFooter(), { headers: { "Cache-Control": "public, max-age=60" } });
  } catch (error) {
    console.error("[mesbo] Footer load failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The footer could not be loaded." }, { status: 500 });
  }
}
