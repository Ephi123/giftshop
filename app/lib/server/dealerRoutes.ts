import { NextResponse } from "next/server";
import { checkPercent, checkPromoInput, dealerLimits, isPromoActiveBody } from "../dealers";
import { requireAuthenticatedSession } from "./access";
import { ensureSchema, getDb } from "./db";
import { createPromoCode, listPromoCodes, loadOwnerDealerPercent, ownerGiven, saveOwnerDealerPercent, setPromoActive } from "./dealers";

// The routes shop owners and service owners share for dealers and promo codes.

type OwnerKind = "shop" | "service";
type Owner = { ok: true; ownerId: string } | { ok: false; response: NextResponse };
const noStore = { headers: { "Cache-Control": "no-store" } };

/** An approved dealer, for their money routes. */
export async function requireDealer(): Promise<Owner> {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access;
  await ensureSchema();
  const result = await getDb().query("SELECT 1 FROM dealer_profiles WHERE user_id = $1 AND status = 'approved'", [access.session.user.id]);
  if (!result.rowCount) return { ok: false, response: NextResponse.json({ error: "Only approved dealers can do this." }, { status: 403 }) };
  return { ok: true, ownerId: access.session.user.id };
}

/** GET: their dealer percent, promo codes and what they gave. PATCH { dealerPercent }. POST: a new promo code. */
export function ownerCodeRoutes(kind: OwnerKind, requireOwner: () => Promise<Owner>) {
  return {
    async GET() {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      try {
        const [dealerPercent, promoCodes, given] = await Promise.all([
          loadOwnerDealerPercent(kind, owner.ownerId), listPromoCodes(kind, owner.ownerId), ownerGiven(kind, owner.ownerId),
        ]);
        return NextResponse.json({ dealerPercent, promoCodes, given }, noStore);
      } catch (error) {
        console.error("[mesbo] Owner codes could not be loaded:", error instanceof Error ? error.message : error);
        return NextResponse.json({ error: "Your codes could not be loaded." }, { status: 500 });
      }
    },
    async PATCH(request: Request) {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      const body = await request.json().catch(() => null) as { dealerPercent?: unknown } | null;
      const percent = checkPercent(body?.dealerPercent, dealerLimits.ownerPercent);
      if (percent === null) return NextResponse.json({ error: "Dealers' share is a percent from 0 to 50." }, { status: 400 });
      await saveOwnerDealerPercent(kind, owner.ownerId, percent);
      return NextResponse.json({ dealerPercent: percent });
    },
    async POST(request: Request) {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      const input = checkPromoInput(await request.json().catch(() => null));
      if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });
      const made = await createPromoCode(kind, owner.ownerId, input, owner.ownerId);
      return "error" in made ? NextResponse.json({ error: made.error }, { status: 409 }) : NextResponse.json(made, { status: 201 });
    },
    /** PATCH /codes/[id] { active }: turns one of their codes on or off. */
    async one(request: Request, context: { params: Promise<{ id: string }> }) {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      const { id } = await context.params;
      const body = await request.json().catch(() => null);
      if (!/^[0-9a-f-]{36}$/i.test(id) || !isPromoActiveBody(body)) return NextResponse.json({ error: "Promo code not found." }, { status: 404 });
      const done = await setPromoActive(id, body.active, { kind, id: owner.ownerId });
      return done ? NextResponse.json({ active: body.active }) : NextResponse.json({ error: "Promo code not found." }, { status: 404 });
    },
  };
}
