import { NextResponse } from "next/server";
import { isUuid } from "../../../../lib/services";
import { requireAdmin } from "../../../../lib/server/access";
import { guardCity } from "../../../../lib/server/adminCities";
import { ensureSchema } from "../../../../lib/server/db";
import { checkPayout, decideWithdrawal, withdrawalArea, withdrawalKind } from "../../../../lib/server/withdrawals";

// The admin sent the money (with the transaction number and the bill), or didn't (it goes back
// to the owner's balance, with why).

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Withdrawal not found." }, { status: 404 });
  await ensureSchema();
  const kind = await withdrawalKind(id);
  const access = await requireAdmin(withdrawalArea(kind));
  if (!access.ok) return access.response;
  if (!kind) return NextResponse.json({ error: "Withdrawal not found." }, { status: 404 });
  const outside = await guardCity(access.session, "withdrawal", id);
  if (outside) return outside;
  if (Number(request.headers.get("content-length") || 0) > 4_500_000) {
    return NextResponse.json({ error: "The PDF is too large: send one under 3 MB, or a photo instead." }, { status: 413 });
  }
  const answer = checkPayout(await request.json().catch(() => null));
  if ("error" in answer) return NextResponse.json({ error: answer.error }, { status: 400 });
  try {
    const done = await decideWithdrawal(id, access.session.user.id, answer);
    return done
      ? NextResponse.json({ updated: true })
      : NextResponse.json({ error: "This withdrawal was already answered." }, { status: 409 });
  } catch (error) {
    console.error("[mesbo] Withdrawal could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The withdrawal could not be saved." }, { status: 500 });
  }
}
