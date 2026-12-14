import { NextResponse } from "next/server";
import { isUuid } from "../../../../lib/services";
import { checkNote, type ReportAction } from "../../../../lib/trust";
import { requireAdmin } from "../../../../lib/server/access";
import { ensureSchema } from "../../../../lib/server/db";
import { decideReport } from "../../../../lib/server/trust";

const actions: ReportAction[] = ["none", "warned", "hidden", "suspended"];

// Admin → Reports: answer a report: no action, warn the owner, take what was reported off the
// shop, or turn the owner off. The note goes to the customer (and the owner, unless no action).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("reports");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { action?: unknown; note?: unknown } | null;
  if (!isUuid(id)) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  if (!actions.includes(body?.action as ReportAction)) return NextResponse.json({ error: "Choose what to do." }, { status: 400 });
  const note = checkNote(body?.note);
  if (!note) return NextResponse.json({ error: "Write what you did, for the customer (5–500 characters)." }, { status: 400 });
  try {
    await ensureSchema();
    const result = await decideReport(id, access.session.user.id, body!.action as ReportAction, note);
    if (result === "missing") return NextResponse.json({ error: "Report not found." }, { status: 404 });
    if (result === "closed") return NextResponse.json({ error: "This report was already answered." }, { status: 409 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    console.error("[mesbo] Report could not be answered:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The answer could not be saved." }, { status: 500 });
  }
}
