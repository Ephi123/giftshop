import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../lib/server/access";
import { ensureSchema } from "../../lib/server/db";
import { listCustomerConversations, startConversation, unreadAnswers } from "../../lib/server/support";
import { checkNewConversation } from "../../lib/support";

// /support: the signed-in person's conversations with Mesob support.
// GET: them all (?unread=1: only how many have an answer not seen yet). POST { subject, message, orderId? }: a new one.

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    if (new URL(request.url).searchParams.get("unread") === "1") {
      return NextResponse.json({ unread: await unreadAnswers(access.session.user.id) }, noStore);
    }
    return NextResponse.json(await listCustomerConversations(access.session.user.id), noStore);
  } catch (error) {
    console.error("[mesbo] Support conversations could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your messages could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const checked = checkNewConversation(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    await ensureSchema();
    const result = await startConversation(access.session.user.id, checked);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Support message could not be sent:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your message could not be sent. Please try again." }, { status: 500 });
  }
}
