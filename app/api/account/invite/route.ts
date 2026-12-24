import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { myInvite } from "../../../lib/server/referrals";

// Account → Invite friends: the customer's invite code (made the first time), friends and rewards.
export async function GET() {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  try {
    return NextResponse.json(await myInvite(access.session.user.id, access.session.user.name || ""), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Invite load failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your invite could not be loaded." }, { status: 500 });
  }
}
