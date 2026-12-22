import { notFound, redirect } from "next/navigation";
import { auth } from "../../../auth";
import { canAdmin } from "../../lib/adminAccess";
import { codeToGiftId } from "../../lib/giftLink";
import { getDb } from "../../lib/server/db";

// Short link printed in gift QR codes: /g/<code> → /gift/<id>, the recipient's message.
// The same QR is on the parcel, so the people carrying it are sent where they need to be instead:
// the delivery person for this order to their delivery (map, address, route), an admin who handles
// orders to the order in Admin. ?gift=1 always opens the gift page (e.g. an admin who is the recipient).
export default async function ShortGiftLink({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ gift?: string }> }) {
  const { code } = await params;
  const { gift } = await searchParams;
  const id = codeToGiftId(code);
  if (!id) notFound();
  const giftPage = `/gift/${id}`;
  if (gift === "1") redirect(giftPage);

  let staffPage: string | null = null;
  try {
    const session = await auth();
    const user = session?.user;
    if (user?.id && !user.mustChangePassword) {
      const order = (await getDb().query<{ id: string; delivery_person_id: string | null; customer_id: string }>(
        `SELECT orders.id::text, orders.delivery_person_id::text, orders.customer_id::text
           FROM gifts JOIN orders ON orders.id = gifts.order_id WHERE gifts.id = $1`,
        [id],
      )).rows[0];
      if (order) {
        if (user.roles.includes("delivery") && order.delivery_person_id === user.id) staffPage = `/delivery?order=${order.id}`;
        // An admin's own order (as the buyer) opens as the gift, like anyone's.
        else if (canAdmin(user, "orders") && order.customer_id !== user.id) staffPage = `/admin?tab=orders&order=${order.id}`;
      }
    }
  } catch (error) {
    console.error("Gift link: couldn't check who scanned it:", error instanceof Error ? error.message : error);
  }
  redirect(staffPage ?? giftPage);
}
