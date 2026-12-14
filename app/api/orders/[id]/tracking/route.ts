import { NextResponse } from "next/server";
import { requireRoles } from "../../../../lib/server/access";
import { canAdmin } from "../../../../lib/adminAccess";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { LIVE_FOR_MS, distanceMeters } from "../../../../lib/server/tracking";
import type { OrderTracking, TrackingStepKey } from "../../../../lib/tracking";

// Live tracking of one order, for the customer who placed it, the admins, and the
// assigned delivery person. Every step comes with its time; while the delivery is on
// its way, the delivery person's last position (if it's recent) is included too.

type Row = {
  order_number: string; status: string; customer_id: string; delivery_person_id: string | null;
  payment_status: string; placed_at: Date; paid_at: Date | null; delivery_assigned_at: Date | null;
  delivery_accepted_at: Date | null; driver_nearby_at: Date | null; driver_arrived_at: Date | null;
  delivered_at: Date | null; location_confirmed_at: Date | null; recipient_name: string | null;
  latitude: number | null; longitude: number | null; gift_id: string | null; opened_at: Date | null;
  thanked_at: Date | null; for_service: boolean; driver_name: string | null; driver_phone: string | null;
  position_latitude: number | null; position_longitude: number | null; position_accuracy: number | null;
  position_updated_at: Date | null;
};

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("customer", "admin", "delivery");
  if (!access.ok) return access.response;
  const { session } = access;
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });

  await ensureSchema();
  let row: Row | undefined;
  try {
    const result = await getDb().query<Row>(
      `SELECT orders.order_number, orders.status::text AS status, orders.customer_id::text,
              orders.delivery_person_id::text, orders.payment_status, orders.placed_at, orders.paid_at,
              orders.delivery_assigned_at, orders.delivery_accepted_at, orders.driver_nearby_at,
              orders.driver_arrived_at,
              (SELECT max(events.created_at) FROM order_status_events events
                WHERE events.order_id = orders.id AND events.status = 'delivered') AS delivered_at,
              deliveries.location_confirmed_at, COALESCE(bookings.business_name, deliveries.recipient_name) AS recipient_name,
              bookings.id IS NOT NULL AS for_service, deliveries.latitude, deliveries.longitude,
              gifts.id::text AS gift_id, gifts.opened_at,
              (SELECT min(replies.created_at) FROM gift_replies replies WHERE replies.gift_id = gifts.id) AS thanked_at,
              drivers.display_name AS driver_name, driver_profiles.phone_e164 AS driver_phone,
              positions.latitude AS position_latitude, positions.longitude AS position_longitude,
              positions.accuracy_m AS position_accuracy, positions.updated_at AS position_updated_at
         FROM orders
         LEFT JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         LEFT JOIN gifts ON gifts.order_id = orders.id
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
         LEFT JOIN app_users drivers ON drivers.id = orders.delivery_person_id
         LEFT JOIN delivery_profiles driver_profiles ON driver_profiles.user_id = orders.delivery_person_id
         LEFT JOIN delivery_positions positions ON positions.user_id = orders.delivery_person_id
        WHERE orders.id = $1`,
      [id],
    );
    row = result.rows[0];
  } catch (error) {
    console.error("[mesbo] Loading order tracking failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Tracking couldn't be loaded." }, { status: 500 });
  }

  const roles = session.user.roles;
  const isAdmin = canAdmin(session.user, "orders");
  const allowed = row && (isAdmin || row.customer_id === session.user.id ||
    (roles.includes("delivery") && row.delivery_person_id === session.user.id));
  if (!row || !allowed) return NextResponse.json({ error: "Order not found." }, { status: 404 });

  const iso = (value: Date | null) => (value ? new Date(value).toISOString() : null);
  const delivered = row.status === "delivered";
  const onTheWay = row.status === "shipped" && Boolean(row.delivery_accepted_at) && !delivered;
  const destination = row.latitude !== null && row.longitude !== null ? { latitude: row.latitude, longitude: row.longitude } : null;
  const fresh = row.position_updated_at && Date.now() - new Date(row.position_updated_at).getTime() < LIVE_FOR_MS;
  const position = onTheWay && fresh && row.position_latitude !== null && row.position_longitude !== null
    ? {
        latitude: row.position_latitude,
        longitude: row.position_longitude,
        accuracy: row.position_accuracy,
        updatedAt: iso(row.position_updated_at)!,
      }
    : null;

  const steps: { key: TrackingStepKey; at: string | null }[] = [
    { key: "placed", at: iso(row.placed_at) },
    ...(row.payment_status === "paid" ? [{ key: "paid" as const, at: iso(row.paid_at) }] : []),
    { key: "assigned", at: iso(row.delivery_assigned_at) ?? (row.delivery_person_id && row.delivery_accepted_at ? iso(row.delivery_accepted_at) : null) },
    { key: "accepted", at: iso(row.delivery_accepted_at) },
    ...(row.gift_id && !row.for_service ? [{ key: "locationConfirmed" as const, at: iso(row.location_confirmed_at) }] : []),
    ...(destination ? [{ key: "nearby" as const, at: iso(row.driver_nearby_at) }, { key: "arrived" as const, at: iso(row.driver_arrived_at) }] : []),
    { key: "delivered", at: iso(row.delivered_at) ?? (delivered ? iso(row.driver_arrived_at) : null) },
    ...(row.gift_id ? [{ key: "opened" as const, at: iso(row.opened_at) }, { key: "thanked" as const, at: iso(row.thanked_at) }] : []),
  ];

  const tracking: OrderTracking = {
    orderNumber: row.order_number,
    status: row.status,
    live: onTheWay,
    steps,
    recipientName: row.recipient_name || "",
    destination,
    position,
    distanceMeters: position && destination ? Math.round(distanceMeters(position, destination)) : null,
    driver: row.delivery_person_id && row.driver_name
      ? {
          // Customers see the first name; the shop also gets the phone number.
          name: isAdmin ? row.driver_name : row.driver_name.trim().split(" ")[0],
          phone: isAdmin || row.delivery_person_id === session.user.id ? row.driver_phone : null,
        }
      : null,
  };
  return NextResponse.json(tracking, { headers: { "Cache-Control": "no-store" } });
}
