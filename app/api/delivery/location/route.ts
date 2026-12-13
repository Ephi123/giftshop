import { NextResponse } from "next/server";
import { requireRoles } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { sendSms } from "../../../lib/server/sms";
import { ARRIVAL_ACCURACY_METERS, ARRIVED_METERS, NEARBY_METERS, distanceMeters } from "../../../lib/server/tracking";

// The delivery screen sends the driver's position here every few seconds while
// they have an accepted delivery on the way. It's saved for live tracking, and
// each delivery moves on by itself:
// - within about 1 km: "nearly there". Sender and shop are told; the recipient is
//   texted to get ready.
// - within about 150 m: "arrived". Sender and shop are told.

type Body = { latitude?: unknown; longitude?: unknown; accuracy?: unknown };
type ActiveOrder = {
  id: string; order_number: string; customer_id: string;
  latitude: number; longitude: number; recipient_name: string; recipient_phone: string;
  nearby: boolean; arrived: boolean; sender_name: string | null; for_service: boolean;
};

export async function POST(request: Request) {
  const access = await requireRoles("delivery");
  if (!access.ok) return access.response;
  const { session } = access;
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Location must be valid JSON." }, { status: 400 });
  }
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const accuracy = body.accuracy === undefined || body.accuracy === null ? null : Number(body.accuracy);
  if (
    typeof body.latitude !== "number" || typeof body.longitude !== "number" ||
    !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 || Math.abs(longitude) > 180 ||
    (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0))
  ) {
    return NextResponse.json({ error: "Send a valid position." }, { status: 400 });
  }

  await ensureSchema();
  const here = { latitude, longitude };
  const texts: { phone: string; message: string }[] = [];
  const events: { orderNumber: string; event: "nearby" | "arrived" }[] = [];
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO delivery_positions (user_id, latitude, longitude, accuracy_m, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (user_id) DO UPDATE
         SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
             accuracy_m = EXCLUDED.accuracy_m, updated_at = now()`,
      [session.user.id, latitude, longitude, accuracy],
    );
    // This driver's accepted deliveries on the way, with a map pin, not yet arrived.
    const active = await client.query<ActiveOrder>(
      `SELECT orders.id::text, orders.order_number, orders.customer_id::text,
              deliveries.latitude, deliveries.longitude, COALESCE(bookings.business_name, deliveries.recipient_name) AS recipient_name,
              COALESCE(NULLIF(bookings.business_phone, ''), deliveries.phone) AS recipient_phone, bookings.id IS NOT NULL AS for_service,
              orders.driver_nearby_at IS NOT NULL AS nearby, orders.driver_arrived_at IS NOT NULL AS arrived,
              users.display_name AS sender_name
         FROM orders
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
         LEFT JOIN app_users users ON users.id = orders.customer_id
        WHERE orders.delivery_person_id = $1 AND orders.status = 'shipped'
          AND orders.delivery_accepted_at IS NOT NULL AND orders.driver_arrived_at IS NULL
          AND deliveries.latitude IS NOT NULL AND deliveries.longitude IS NOT NULL
        FOR UPDATE OF orders`,
      [session.user.id],
    );
    for (const order of active.rows) {
      const away = distanceMeters(here, { latitude: order.latitude, longitude: order.longitude });
      const preciseEnough = accuracy === null || accuracy <= ARRIVAL_ACCURACY_METERS;
      const first = order.recipient_name.split(" ")[0];
      if (away <= ARRIVED_METERS && preciseEnough) {
        await client.query(
          "UPDATE orders SET driver_arrived_at = now(), driver_nearby_at = COALESCE(driver_nearby_at, now()) WHERE id = $1",
          [order.id],
        );
        await notify(client, order, "driver_arrived",
          `Order ${order.order_number}: the delivery person has arrived at ${first}'s location.`,
          `The delivery person arrived at the drop-off for order ${order.order_number}.`);
        events.push({ orderNumber: order.order_number, event: "arrived" });
        if (!order.nearby) texts.push(arrivingText(order));
      } else if (away <= NEARBY_METERS && !order.nearby) {
        await client.query("UPDATE orders SET driver_nearby_at = now() WHERE id = $1", [order.id]);
        await notify(client, order, "driver_nearby",
          `Order ${order.order_number} is nearly there: the delivery person is less than 1 km from ${first}.`,
          `Order ${order.order_number} is less than 1 km from the drop-off.`);
        events.push({ orderNumber: order.order_number, event: "nearby" });
        texts.push(arrivingText(order));
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Saving the delivery position failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your position couldn't be saved." }, { status: 500 });
  } finally {
    client.release();
  }

  // After saving: an SMS problem must not undo the update.
  await Promise.allSettled(texts.map((text) => sendSms(text.phone, text.message)));
  return NextResponse.json({ saved: true, events });
}

function arrivingText(order: ActiveOrder) {
  if (order.for_service) {
    return { phone: order.recipient_phone, message: `Mesbo: the flower or products for your booking (order ${order.order_number}) are a few minutes away.` };
  }
  const from = order.sender_name?.trim().split(" ")[0];
  return {
    phone: order.recipient_phone,
    message: `Mesbo: Hi ${order.recipient_name.split(" ")[0]}, your gift${from ? ` from ${from}` : ""} is a few minutes away. Please be ready to receive it.`,
  };
}

async function notify(
  client: import("pg").PoolClient,
  order: ActiveOrder,
  event: "driver_nearby" | "driver_arrived",
  customerMessage: string,
  adminMessage: string,
) {
  await client.query(
    `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, $3, $4)`,
    [order.customer_id, order.id, event, customerMessage],
  );
  await client.query(
    `INSERT INTO user_notifications (recipient_role, order_id, event_type, message) VALUES ('admin', $1, $2, $3)`,
    [order.id, event, adminMessage],
  );
}
