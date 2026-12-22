import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf } from "../../../lib/server/adminCities";
import { ensureSchema } from "../../../lib/server/db";
import { listStaffConversations, supportCounts, supportTeam } from "../../../lib/server/support";
import { isSupportView } from "../../../lib/support";

// Admin → Support: the conversations in one list (?view=waiting|mine|open|closed, ?q= search),
// how many are in each, and who is on the support team.

export async function GET(request: Request) {
  const access = await requireAdmin("support");
  if (!access.ok) return access.response;
  const params = new URL(request.url).searchParams;
  const view = isSupportView(params.get("view")) ? params.get("view") as Parameters<typeof listStaffConversations>[1] : "waiting";
  const search = (params.get("q") || "").slice(0, 80);
  try {
    await ensureSchema();
    const me = access.session.user.id;
    const [conversations, counts, team] = await Promise.all([listStaffConversations(me, view, search, cityLimitOf(access.session)), supportCounts(me, cityLimitOf(access.session)), supportTeam()]);
    return NextResponse.json({ conversations, counts, team, me }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Support inbox could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The support messages could not be loaded." }, { status: 500 });
  }
}
