import { NextResponse } from "next/server";
import { requireRoles } from "../../../../../lib/server/access";
import { phoneCodeMatches } from "../../../../../lib/server/accounts";
import { getDb } from "../../../../../lib/server/db";
import { sendSms } from "../../../../../lib/server/sms";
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
    }>(
      `SELECT orders.status, orders.customer_id::text, orders.order_number,
              senders.phone_e164 AS sender_phone, deliveries.recipient_name,
              deliveries.phone AS recipient_phone, gifts.id::text AS gift_id
         FROM orders
         JOIN delivery_profiles profiles ON profiles.user_id = orders.delivery_person_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         JOIN customer_profiles senders ON senders.user_id = orders.customer_id
         LEFT JOIN gifts ON gifts.order_id = orders.id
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
    const message = `Order ${current.order_number} has been delivered and confirmed by the recipient.`;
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
    await client.query("COMMIT");

    // Text messages go out after the delivery is saved; an SMS failure must not undo it.
    const origin = (process.env.AUTH_URL || new URL(request.url).origin).replace(/\/$/, "");
    const messages: Promise<unknown>[] = [];
    if (current.sender_phone) {
      messages.push(sendSms(
        current.sender_phone,
        `Mesbo: your gift (order ${current.order_number}) was delivered to ${current.recipient_name} and confirmed by them.`,
      ));
    }
    if (current.gift_id) {
      messages.push(sendSms(
        current.recipient_phone,
        `Mesbo: your gift has arrived! Scan the QR code on the parcel, or open ${origin}/gift/${current.gift_id}. We'll text you a code to open the message.`,
      ));
    }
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
