import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { requireRoles } from "../../../../../lib/server/access";
import { hashPhoneCode } from "../../../../../lib/server/accounts";
import { getDb } from "../../../../../lib/server/db";
import { sendSms } from "../../../../../lib/server/sms";

export async function POST(
  _request: Request,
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
  try {
    const order = await getDb().query<{ phone: string }>(
      // With a booked service the parcel goes to the business, so the code does too.
      `SELECT COALESCE(NULLIF(bookings.business_phone, ''), deliveries.phone) AS phone
         FROM orders
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         JOIN delivery_profiles profiles ON profiles.user_id = orders.delivery_person_id
        WHERE orders.id = $1 AND orders.delivery_person_id = $2
          AND orders.status = 'shipped' AND profiles.active = true`,
      [id, session.user.id],
    );
    if (!order.rows[0]) {
      return NextResponse.json({ error: "This order must be assigned to your active account and marked shipped first." }, { status: 409 });
    }
    const recent = await getDb().query<{ count: string; last_sent_at: Date | null }>(
      `SELECT COUNT(*)::text AS count, MAX(created_at) AS last_sent_at
         FROM phone_verifications
        WHERE order_id = $1 AND user_id = $2 AND purpose = 'delivery'
          AND created_at > now() - interval '1 hour'`,
      [id, session.user.id],
    );
    const count = Number(recent.rows[0]?.count || 0);
    const lastSentAt = recent.rows[0]?.last_sent_at;
    if (count >= 5 || (lastSentAt && Date.now() - lastSentAt.getTime() < 60_000)) {
      return NextResponse.json({ error: "Please wait before requesting another delivery code." }, { status: 429 });
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const result = await getDb().query<{ id: string }>(
      `INSERT INTO phone_verifications
         (phone_e164, purpose, code_hash, user_id, order_id, expires_at)
       VALUES ($1, 'delivery', $2, $3, $4, now() + interval '10 minutes')
       RETURNING id`,
      [order.rows[0].phone, hashPhoneCode(code), session.user.id, id],
    );
    const verificationId = result.rows[0]?.id;
    if (!verificationId) throw new Error("Could not create the delivery code.");
    try {
      const deliverySms = await sendSms(
        order.rows[0].phone,
        `Your Mesbo delivery confirmation code is ${code}. Share it with your delivery person only when the parcel arrives. It expires in 10 minutes.`,
      );
      return NextResponse.json({
        sent: true,
        ...(deliverySms.mocked && process.env.NODE_ENV !== "production" ? { demoCode: code } : {}),
      });
    } catch (error) {
      await getDb().query("DELETE FROM phone_verifications WHERE id = $1", [verificationId]);
      throw error;
    }
  } catch {
    return NextResponse.json({ error: "The delivery code could not be sent. Check SMS configuration and try again." }, { status: 502 });
  }
}
