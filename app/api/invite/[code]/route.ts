import { NextResponse } from "next/server";
import { normalizeCode } from "../../../lib/dealers";
import { publicInvite } from "../../../lib/server/referrals";

// The welcome on the shop for someone who opened a friend's invite link: who, and how much off.
export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  const code = normalizeCode((await context.params).code);
  if (code.length < 4 || code.length > 16) return NextResponse.json({ error: "Invite not found." }, { status: 404 });
  try {
    const invite = await publicInvite(code);
    return invite ? NextResponse.json(invite, { headers: { "Cache-Control": "public, max-age=300" } }) : NextResponse.json({ error: "Invite not found." }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Invite not found." }, { status: 500 });
  }
}
