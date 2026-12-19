import { NextResponse } from "next/server";
import { dealerLimits } from "../../lib/dealers";
import { requireAuthenticatedSession } from "../../lib/server/access";
import { ensureSchema } from "../../lib/server/db";
import { applyAsDealer, loadDealerMe } from "../../lib/server/dealers";

// /dealer: the signed-in person's dealer account. GET: its state, code and earnings.
// POST { howShare }: asks to become a dealer (the admin approves).

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await loadDealerMe(access.session.user.id), noStore);
  } catch (error) {
    console.error("[mesbo] Dealer account could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your dealer account could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { howShare?: unknown } | null;
  const howShare = typeof body?.howShare === "string" ? body.howShare.replace(/\s+/g, " ").trim() : "";
  if (howShare.length < dealerLimits.howShare.min || howShare.length > dealerLimits.howShare.max) {
    return NextResponse.json({ error: "Tell us in a sentence or two where and how you will share Mesob's products." }, { status: 400 });
  }
  try {
    await ensureSchema();
    const done = await applyAsDealer(access.session.user.id, howShare);
    return "error" in done ? NextResponse.json({ error: done.error }, { status: done.status }) : NextResponse.json({ applied: true }, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Dealer application failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your application could not be sent. Please try again." }, { status: 500 });
  }
}
