import { NextResponse } from "next/server";
import { normalizeGiftCode } from "../../lib/giftCode";
import { ensureSchema, getDb } from "../../lib/server/db";
import { giftAccessCookie, isSecureRequest } from "../../lib/server/giftAccess";

// /m/<gift code>: the link in the recipient's SMS (and the "type your code" box on
// /scan). Holding the code proves it's the recipient, so this remembers it in a
// cookie for that one gift and opens the gift page: before delivery that page
// confirms the location, after delivery it opens the gift.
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
  response.headers.append("Set-Cookie", giftAccessCookie(id, isSecureRequest(request)));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
