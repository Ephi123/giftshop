import { notFound, redirect } from "next/navigation";
import { normalizeGiftCode } from "../../lib/giftCode";
import { ensureSchema, getDb } from "../../lib/server/db";

// /m/<message code> → the gift page. Used by the "type your code" box on /scan.
// Finding the gift is all a code does: opening it still needs the recipient's
// phone and the gift password.
export const dynamic = "force-dynamic";

export default async function MessageCodeLink({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = normalizeGiftCode(decodeURIComponent(raw));
  if (!code) notFound();
  await ensureSchema();
  const result = await getDb().query<{ id: string }>("SELECT id::text FROM gifts WHERE message_code = $1", [code]);
  const id = result.rows[0]?.id;
  if (!id) redirect(`/scan?missing=${encodeURIComponent(code)}`);
  redirect(`/gift/${id}`);
}
