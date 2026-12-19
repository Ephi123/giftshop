import { NextResponse } from "next/server";
import { isPromoActiveBody } from "../../../../lib/dealers";
import { requireAdmin } from "../../../../lib/server/access";
import { ensureSchema } from "../../../../lib/server/db";
import { setPromoActive } from "../../../../lib/server/dealers";

// PATCH { active }: turns any promo code on or off (Mesob's, or an owner's that misbehaves).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("dealers");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !isPromoActiveBody(body)) return NextResponse.json({ error: "Promo code not found." }, { status: 404 });
  await ensureSchema();
  return (await setPromoActive(id, body.active, null)) ? NextResponse.json({ active: body.active }) : NextResponse.json({ error: "Promo code not found." }, { status: 404 });
}
