import { NextResponse } from "next/server";
import { requireRoles } from "../../../../../lib/server/access";
import { ensureSchema, getDb } from "../../../../../lib/server/db";
import { notifyGiftRecipient, siteOrigin } from "../../../../../lib/server/payments";
import { sendSms } from "../../../../../lib/server/sms";
import { owesExtraShipping } from "../../../../../lib/server/extraShipping";

// The assigned delivery person accepts the order: it is now on its way (shipped),
// the sender and the shop are told, and the gift recipient gets the "your gift is
// on its way" SMS with a link to confirm or change the delivery location. The sender
// gets an SMS with a link to track the delivery.

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("delivery");
  if (!access.ok) return access.response;
  const { session } = access;
  if (!session.user.phoneVerified) return NextResponse.json({ error: "Verify your phone before accessing deliveries." }, { status: 403 });
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });

  await ensureSchema();
  const client = await getDb().connect();
  let orderNumber = "";
  let senderPhone: string | null = null;
  let recipientName = "";
  try {
    await client.query("BEGIN");
    const found = await client.query<{
      status: string; accepted: boolean; order_number: string; customer_id: string;
      sender_phone: string | null; recipient_name: string | null; for_service: boolean;
    }>(
      `SELECT orders.status::text AS status, orders.delivery_accepted_at IS NOT NULL AS accepted,
              orders.order_number, orders.customer_id::text AS customer_id,
              senders.phone_e164 AS sender_phone, COALESCE(bookings.business_name, deliveries.recipient_name) AS recipient_name,
              bookings.id IS NOT NULL AS for_service
         FROM orders
         JOIN delivery_profiles profiles ON profiles.user_id = orders.delivery_person_id
         LEFT JOIN customer_profiles senders ON senders.user_id = orders.customer_id
         LEFT JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
        WHERE orders.id = $1 AND orders.delivery_person_id = $2 AND profiles.active = true
          AND orders.payment_status IN ('paid', 'unpaid')
        FOR UPDATE OF orders`,
      [id, session.user.id],
    );
    const order = found.rows[0];
    if (!order) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This order isn't assigned to your active delivery account." }, { status: 404 });
    }
    if (order.status === "delivered") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This order has already been delivered." }, { status: 409 });
    }
    if (order.accepted) {
      await client.query("ROLLBACK");
      return NextResponse.json({ accepted: true, alreadyAccepted: true });
    }
    if (await owesExtraShipping(id, client)) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Don't pick it up yet: the buyer still has to pay extra shipping for the new location." }, { status: 409 });
    }
    orderNumber = order.order_number;
    senderPhone = order.sender_phone;
    // With a booked service the parcel goes to the business, so it's named in full.
    recipientName = order.for_service ? order.recipient_name || "" : (order.recipient_name || "").split(" ")[0];
    await client.query(
      "UPDATE orders SET delivery_accepted_at = now(), status = 'shipped' WHERE id = $1",
      [id],
    );
    if (order.status !== "shipped") {
      await client.query(
        `INSERT INTO order_status_events (order_id, previous_status, status, tracking_number, changed_by)
         SELECT id, $2::order_status, 'shipped', tracking_number, $3 FROM orders WHERE id = $1`,
        [id, order.status, session.user.id],
      );
    }
    await client.query(
      `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
       VALUES ($1, $2, 'order_status_updated', $3)`,
      [order.customer_id, id, `Order ${order.order_number} is on its way: the delivery person has it.`],
    );
    await client.query(
      `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
       VALUES ('admin', $1, 'order_status_updated', $2)`,
      [id, `${session.user.name || "A delivery person"} received the items for order ${order.order_number}: it's shipped. Track them live on the order.`],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Accepting the delivery failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The order couldn't be accepted. Please try again." }, { status: 500 });
  } finally {
    client.release();
  }

  // After the order is saved: an SMS problem must not undo the acceptance.
  const origin = siteOrigin(request);
  const recipientTexted = await notifyGiftRecipient(id, origin).catch(() => false);
  if (senderPhone) {
    await sendSms(
      senderPhone,
      `Mesob: your gift (order ${orderNumber}) is on its way${recipientName ? ` to ${recipientName}` : ""}. Track it live: ${origin}/account/orders?order=${id}`,
    ).catch(() => undefined);
  }
  return NextResponse.json({ accepted: true, orderNumber, recipientTexted });
}
