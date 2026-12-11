import { NextResponse } from "next/server";
import { normalizeGiftCode } from "../../lib/giftCode";
import { ensureSchema, getDb } from "../../lib/server/db";
import { giftAccessCookie, isSecureRequest } from "../../lib/server/giftAccess";

// /m/<gift code>: the link in the recipient's "your gift is on its way" SMS (and the
// "type your code" box on /scan). It remembers, in a cookie for that one gift, that
// this browser may confirm or change the delivery location, then opens the gift page.
// Opening the gift itself needs the code we text when the QR on the parcel is scanned.
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code: raw } = await context.params;
  const origin = new URL(request.url).origin;
  const code = normalizeGiftCode(decodeURIComponent(raw));
  if (!code) return NextResponse.redirect(`${origin}/scan?missing=${encodeURIComponent(raw.slice(0, 20))}`);
  await ensureSchema();
  const result = await getDb().query<{ id: string }>("SELECT id::text FROM gifts WHERE message_code = $1", [code]);
  const id = result.rows[0]?.id;
  if (!id) return NextResponse.redirect(`${origin}/scan?missing=${encodeURIComponent(code)}`);
  const response = NextResponse.redirect(`${origin}/gift/${id}`);
  response.headers.append("Set-Cookie", giftAccessCookie("location", id, isSecureRequest(request)));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
