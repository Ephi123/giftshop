import { NextResponse } from "next/server";
import { normalizeGiftCode } from "../../lib/giftCode";
import { checkReview } from "../../lib/services";
import { ensureSchema, getDb } from "../../lib/server/db";

// The person who had a service rates it. They need no account: the private link in
// their SMS proves who they are. The same link changes their rating later.

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { code?: unknown; token?: unknown } | null;
  const code = normalizeGiftCode(typeof body?.code === "string" ? body.code.slice(0, 20) : "");
  const token = typeof body?.token === "string" ? body.token.slice(0, 60) : "";
  if (!code || !token) return NextResponse.json({ error: "Open the link in your SMS again to rate the service." }, { status: 400 });
  const review = checkReview(body);
  if ("error" in review) return NextResponse.json({ error: review.error }, { status: 400 });
  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const found = await client.query<{ id: string; owner_id: string | null; order_id: string; service_name: string; recipient_name: string; stars: number | null }>(
      `SELECT bookings.id::text, bookings.owner_id::text, bookings.order_id::text, bookings.service_name, bookings.stars, deliveries.recipient_name
         FROM service_bookings bookings JOIN order_deliveries deliveries ON deliveries.order_id = bookings.order_id
        WHERE bookings.service_code = $1 AND bookings.rating_token = $2 AND bookings.status = 'done'
        FOR UPDATE OF bookings`,
      [code, token],
    );
    const booking = found.rows[0];
    if (!booking) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Open the link in your SMS again to rate the service." }, { status: 403 });
    }
    await client.query("UPDATE service_bookings SET stars = $2, review = $3, rated_at = now() WHERE id = $1", [booking.id, review.stars, review.text || null]);
    if (booking.stars === null && booking.owner_id) {
      await client.query(
        "INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, 'service_rated', $3)",
        [booking.owner_id, booking.order_id, `${booking.recipient_name.trim().split(/\s+/)[0]} rated ${booking.service_name}: ${review.stars} out of 5 stars.`],
      );
    }
    // A poor rating (1 or 2 stars) is worth the admin's look.
    if (review.stars <= 2) {
      await client.query(
        "INSERT INTO user_notifications (recipient_role, event_type, message) VALUES ('admin', 'service_rating_low', $1)",
        [`${booking.service_name} got ${review.stars} out of 5 stars${review.text ? `: "${review.text.slice(0, 120)}"` : "."} See it in Admin → Services.`],
      );
    }
    await client.query("COMMIT");
    return NextResponse.json({ rated: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Rating could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your rating could not be saved. Please try again." }, { status: 500 });
  } finally {
    client.release();
  }
}
