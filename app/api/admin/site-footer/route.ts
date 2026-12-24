import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { loadFooter, saveFooter } from "../../../lib/server/siteFooter";
import { checkFooter } from "../../../lib/siteFooter";

// Admin → Footer: contact numbers, emails, locations and links under the shop pages.

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  return NextResponse.json(await loadFooter(), { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const footer = checkFooter(body);
  if ("error" in footer) return NextResponse.json({ error: footer.error }, { status: 400 });
  try {
    await saveFooter(footer);
    return NextResponse.json(footer);
  } catch (error) {
    console.error("[mesbo] Footer save failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The footer couldn't be saved. Please try again." }, { status: 500 });
  }
}
