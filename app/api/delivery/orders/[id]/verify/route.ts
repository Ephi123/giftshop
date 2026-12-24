import { NextResponse } from "next/server";
import { requireRoles } from "../../../../../lib/server/access";
import { phoneCodeMatches } from "../../../../../lib/server/accounts";
import { getDb } from "../../../../../lib/server/db";
import { sendSms } from "../../../../../lib/server/sms";
import { sendNotificationTelegrams, sendTelegramToPhone } from "../../../../../lib/server/notificationTelegram";
import { arrivalMessage } from "../../../../../lib/server/giftArrival";
import { rewardReferrer } from "../../../../../lib/server/referrals";
import { sendNotificationEmails } from "../../../../../lib/server/notificationEmails";
import { validateOtp } from "../../../../../lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireRoles("delivery");
  if (!access.ok) return access.response;
  const { session } = access;
  if (!session.user.phoneVerified) return NextResponse.json({ error: "Verify your phone before accessing deliveries." }, { status: 403 });
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body !== "object" || body === null ||
    !("code" in body) || typeof body.code !== "string" ||
    validateOtp(body.code)
  ) {
    return NextResponse.json({ error: "Enter the recipient's six-digit delivery code." }, { status: 400 });
  }

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const order = await client.query<{
      status: string; customer_id: string; order_number: string;
      sender_phone: string | null; recipient_name: string; recipient_phone: string; gift_id: string | null;
      business_name: string | null; owner_id: string | null; service_name: string | null;
      message_code: string | null; media_type: string | null; has_song: boolean; has_note: boolean;
      for_self: boolean; recipient_code: string | null;
    }>(
      `SELECT orders.status, orders.customer_id::text, orders.order_number,
              senders.phone_e164 AS sender_phone, deliveries.recipient_name,
              deliveries.phone AS recipient_phone, gifts.id::text AS gift_id,
              bookings.business_name, bookings.owner_id::text, bookings.service_name,
              gifts.message_code, gifts.media_type::text, gifts.music_card_id IS NOT NULL AS has_song,
              COALESCE(gifts.note, '') <> '' AS has_note, orders.for_self, orders.recipient_code
         FROM orders
         JOIN delivery_profiles profiles ON profiles.user_id = orders.delivery_person_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         JOIN customer_profiles senders ON senders.user_id = orders.customer_id
         LEFT JOIN gifts ON gifts.order_id = orders.id
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
        WHERE orders.id = $1 AND orders.delivery_person_id = $2
          AND profiles.active = true AND orders.status = 'shipped'
        FOR UPDATE OF orders`,
      [id, session.user.id],
    );
    const current = order.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This order must be assigned to your active account and marked shipped first." }, { status: 409 });
    }
    const verification = await client.query<{ id: string; code_hash: string; attempts: number }>(
      `SELECT id, code_hash, attempts FROM phone_verifications
        WHERE order_id = $1 AND user_id = $2 AND purpose = 'delivery'
          AND consumed_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [id, session.user.id],
    );
    const challenge = verification.rows[0];
    if (!challenge || challenge.attempts >= 5) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Request a new delivery code; the current one is expired or locked." }, { status: 400 });
    }
    if (!phoneCodeMatches(body.code, challenge.code_hash)) {
      await client.query(
        "UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = $1",
        [challenge.id],
      );
      await client.query("COMMIT");
      return NextResponse.json({ error: "That delivery code is incorrect." }, { status: 400 });
    }

    await client.query("UPDATE phone_verifications SET consumed_at = now() WHERE id = $1", [challenge.id]);
    await client.query("UPDATE orders SET status = 'delivered' WHERE id = $1", [id]);
    await client.query(
      `INSERT INTO order_status_events
         (order_id, previous_status, status, note, changed_by)
       VALUES ($1, $2, 'delivered', 'Recipient confirmed delivery by phone code.', $3)`,
      [id, current.status, session.user.id],
    );
    const message = current.business_name
      ? `Order ${current.order_number} was brought to ${current.business_name}. ${current.recipient_name} gets it at the service.`
      : `Order ${current.order_number} has been delivered and confirmed by the recipient.`;
    await client.query(
      `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
       VALUES ($1, $2, 'delivery_completed', $3)`,
      [current.customer_id, id, message],
    );
    await client.query(
      `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
       VALUES ('admin', $1, 'delivery_completed', $2)`,
      [id, message],
    );
    if (current.owner_id) {
      await client.query(
        `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
         VALUES ($1, $2, 'service_gift_arrived', $3)`,
        [current.owner_id, id, `The flower or products for ${current.recipient_name} (${current.service_name}) have arrived. Keep them for the service and hand them over with the card.`],
      );
    }
    await client.query("COMMIT");

    // Text messages go out after the delivery is saved; an SMS failure must not undo it.
    const origin = (process.env.AUTH_URL || new URL(request.url).origin).replace(/\/$/, "");
    const messages: Promise<unknown>[] = [];
    if (current.sender_phone) {
      messages.push(sendSms(
        current.sender_phone,
        current.business_name
          ? `Mesob: your order ${current.order_number} arrived at ${current.business_name}. ${current.recipient_name} gets it at the service.`
          : `Mesob: your gift (order ${current.order_number}) was delivered to ${current.recipient_name} and confirmed by them.`,
      ));
    }
    // The recipient: what is waiting for them, and where to find out who sent it. Not when it was
    // for the buyer themselves; at a service the QR card is handed over later, with the flower.
    const arrival = current.for_self || current.business_name ? null : arrivalMessage(current, origin);
    if (arrival) {
      messages.push(sendSms(current.recipient_phone, arrival.sms));
      messages.push(sendTelegramToPhone(current.recipient_phone, arrival.telegram, arrival.button, arrival.path).catch(() => false));
    }
    // Paid on delivery with a friend's invite code: the inviter's reward now.
    await rewardReferrer(id).catch(() => false);
    void sendNotificationEmails().catch(() => undefined);
    void sendNotificationTelegrams().catch(() => undefined);
    const results = await Promise.allSettled(messages);
    const smsFailed = results.some((result) => result.status === "rejected");
    return NextResponse.json({ delivered: true, smsFailed });
  } catch {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "Delivery confirmation could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}
