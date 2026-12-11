import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { normalizeGiftCode } from "../../../../../lib/giftCode";
import { isUuid } from "../../../../../lib/services";
import { getDb } from "../../../../../lib/server/db";
import { siteOrigin } from "../../../../../lib/server/payments";
import { requireServiceOwner } from "../../../../../lib/server/serviceOwnerAccess";
import { textAboutRating } from "../../../../../lib/server/services";

// The recipient showed their service code: the service is done and the flower (with
// the QR card) is in their hands, so the message on it can be opened from now on.

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const body = await request.json().catch(() => null) as { code?: unknown } | null;
  const code = normalizeGiftCode(typeof body?.code === "string" ? body.code.slice(0, 40) : "");
  if (!code) return NextResponse.json({ error: "Enter the 8-character service code from their SMS." }, { status: 400 });

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const found = await client.query<{
      status: string; service_code: string; service_name: string; business_name: string; recipient_name: string;
      order_id: string; order_status: string; order_number: string; customer_id: string;
    }>(
      `SELECT bookings.status, bookings.service_code, bookings.service_name, bookings.business_name, deliveries.recipient_name,
              orders.id::text AS order_id, orders.status::text AS order_status, orders.order_number, orders.customer_id::text
         FROM service_bookings bookings
         JOIN orders ON orders.id = bookings.order_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
        WHERE bookings.id = $1 AND bookings.owner_id = $2 AND orders.payment_status IN ('paid', 'unpaid')
        FOR UPDATE OF bookings, orders`,
      [id, access.ownerId],
    );
    const booking = found.rows[0];
    const refuse = async (error: string, status: number) => {
      await client.query("ROLLBACK");
      return NextResponse.json({ error }, { status });
    };
    if (!booking) return await refuse("Booking not found.", 404);
    if (booking.status === "done") return await refuse("This booking is already finished.", 409);
    if (booking.service_code !== code) return await refuse("That code doesn't match this booking. Check their SMS and try again.", 400);

    await client.query("UPDATE service_bookings SET status = 'done', completed_at = now(), rating_token = $2 WHERE id = $1", [id, randomBytes(9).toString("base64url")]);
    // The owner had the flower even if the delivery was never confirmed.
    if (booking.order_status !== "delivered") {
      await client.query("UPDATE orders SET status = 'delivered' WHERE id = $1", [booking.order_id]);
      await client.query(
        `INSERT INTO order_status_events (order_id, previous_status, status, note, changed_by)
         VALUES ($1, $2, 'delivered', 'Handed over at the service.', $3)`,
        [booking.order_id, booking.order_status, access.ownerId],
      );
    }
    const message = `${booking.recipient_name} got ${booking.service_name} at ${booking.business_name} (order ${booking.order_number}).`;
    await client.query(
      `INSERT INTO user_notifications (recipient_user_id, recipient_role, order_id, event_type, message)
       VALUES ($1, NULL, $2, 'service_done', $3), (NULL, 'admin', $2, 'service_done', $3)`,
      [booking.customer_id, booking.order_id, message],
    );
    await client.query("COMMIT");
    await textAboutRating(id, siteOrigin(request));
    return NextResponse.json({ done: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Finishing a booking failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The booking could not be saved. Please try again." }, { status: 500 });
  } finally {
    client.release();
  }
}
