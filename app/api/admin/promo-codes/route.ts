import { NextResponse } from "next/server";
import { checkPromoInput } from "../../../lib/dealers";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { createPromoCode } from "../../../lib/server/dealers";

// POST: a new Mesob promo code (its discount is on the whole bag, and Mesob pays it).
export async function POST(request: Request) {
  const access = await requireAdmin("dealers");
  if (!access.ok) return access.response;
  const input = checkPromoInput(await request.json().catch(() => null));
  if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });
  await ensureSchema();
  const made = await createPromoCode("mesob", null, input, access.session.user.id);
  return "error" in made ? NextResponse.json({ error: made.error }, { status: 409 }) : NextResponse.json(made, { status: 201 });
}
