import { NextResponse } from "next/server";
import { normalizeCode } from "../../lib/dealers";
import { requireAuthenticatedSession } from "../../lib/server/access";
import { ensureSchema } from "../../lib/server/db";
import { checkDealerCode, findPromo, promoForCheckout } from "../../lib/server/dealers";
import { mayUseAi } from "../../lib/server/gemini";

// Checkout's code boxes. GET ?promo=CODE: the promo code's percent and whose items it is for.
// GET ?dealer=CODE: whether it is a working dealer's code (and their first name).
// Signed in only, and a few tries at a time, so codes can't be guessed.

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const params = new URL(request.url).searchParams;
  const promo = normalizeCode(params.get("promo"));
  const dealer = normalizeCode(params.get("dealer"));
  if (!promo && !dealer) return NextResponse.json({ error: "Enter a code." }, { status: 400 });
  if (!mayUseAi("codes", access.session.user.id)) {
    return NextResponse.json({ error: "Too many codes tried. Wait a few minutes and try again." }, { status: 429 });
  }
  try {
    await ensureSchema();
    if (promo) {
      const found = await findPromo(promo);
      return "error" in found ? NextResponse.json({ error: found.error }, { status: 404 }) : NextResponse.json(promoForCheckout(found), noStore);
    }
    const found = await checkDealerCode(dealer);
    return found ? NextResponse.json(found, noStore) : NextResponse.json({ error: "That dealer code doesn't work. Check it, or leave it empty." }, { status: 404 });
  } catch (error) {
    console.error("[mesbo] Code check failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The code could not be checked. Please try again." }, { status: 500 });
  }
}
