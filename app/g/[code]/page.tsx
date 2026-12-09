import { notFound, redirect } from "next/navigation";
import { codeToGiftId } from "../../lib/giftLink";

// Short link printed in gift QR codes: /g/<code> → /gift/<id>
export default async function ShortGiftLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const id = codeToGiftId(code);
  if (!id) notFound();
  redirect(`/gift/${id}`);
}
