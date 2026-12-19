import { NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/access";
import { ensureSchema } from "../../../../lib/server/db";
import { decideDealer, type DealerDecision } from "../../../../lib/server/dealers";

// PATCH { decision: approve | refuse | stop | restart, note? }: answers a dealer's application,
// or stops (or restarts) a dealer. They are told, with the note.

const decisions: DealerDecision[] = ["approve", "refuse", "stop", "restart"];

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("dealers");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { decision?: unknown; note?: unknown } | null;
  const decision = decisions.find((item) => item === body?.decision);
  const note = typeof body?.note === "string" ? body.note.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !decision) return NextResponse.json({ error: "Dealer not found." }, { status: 404 });
  if ((decision === "refuse" || decision === "stop") && !note) return NextResponse.json({ error: "Tell them why, in a few words." }, { status: 400 });
  await ensureSchema();
  const done = await decideDealer(id, decision, note, access.session.user.id);
  return done ? NextResponse.json({ done: true }) : NextResponse.json({ error: "This dealer was already answered. Reload the page." }, { status: 409 });
}
