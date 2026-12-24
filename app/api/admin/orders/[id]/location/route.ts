import { NextResponse } from "next/server";
import { requireAdmin } from "../../../../../lib/server/access";
import { ensureSchema, getDb } from "../../../../../lib/server/db";
import { firstError, hasErrors, validateDelivery } from "../../../../../lib/validation";
import { requoteShipping } from "../../../../../lib/server/extraShipping";
import { sendNotificationEmails } from "../../../../../lib/server/notificationEmails";
import { sendNotificationTelegrams } from "../../../../../lib/server/notificationTelegram";

// Admin → Orders: change where an order is delivered (the address and the map pin), for example
// after the recipient calls. The buyer and the assigned delivery person are told.

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  const text = (key: string) => (typeof body[key] === "string" ? String(body[key]).trim() : "");
  const address = { addressLine1: text("addressLine1"), addressLine2: text("addressLine2"), city: text("city"), region: text("region") };
  let latitude: number | null = null, longitude: number | null = null;
  if (body.latitude != null || body.longitude != null) {
    if (!isCoordinate(body.latitude, 90) || !isCoordinate(body.longitude, 180)) {
      return NextResponse.json({ error: "The map pin isn't valid. Move it or remove it and try again." }, { status: 400 });
    }
    latitude = Math.round(body.latitude * 1e6) / 1e6;
    longitude = Math.round(body.longitude * 1e6) / 1e6;
  }
  try {
    await ensureSchema();
    const client = await getDb().connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<{ order_number: string; status: string; customer_id: string; delivery_person_id: string | null; recipient_name: string; phone: string; postal_code: string; country: string }>(
        `SELECT orders.order_number, orders.status, orders.customer_id::text, orders.delivery_person_id::text,
                deliveries.recipient_name, deliveries.phone, deliveries.postal_code, deliveries.country
           FROM orders JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
          WHERE orders.id = $1 FOR UPDATE OF deliveries`,
        [id],
      );
      const order = found.rows[0];
      if (!order) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Order not found." }, { status: 404 });
      }
      if (order.status === "delivered") {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "This order has already been delivered." }, { status: 409 });
      }
      const errors = validateDelivery({ recipientName: order.recipient_name, phone: order.phone, postalCode: order.postal_code, country: order.country, ...address });
      if (hasErrors(errors)) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: firstError(errors) }, { status: 400 });
      }
      await client.query(
        `UPDATE order_deliveries SET address_line_1 = $2, address_line_2 = $3, city = $4, region = $5, latitude = $6, longitude = $7
          WHERE order_id = $1`,
        [id, address.addressLine1, address.addressLine2 || null, address.city, address.region, latitude, longitude],
      );
      // A farther spot may cost more shipping: the buyer is asked to pay it before it ships, in one
      // message that also says the location changed.
      const requote = await requoteShipping(client, id);
      const message = `Mesob updated the delivery location for order ${order.order_number}: ${address.addressLine1}, ${address.city}.`;
      if (!requote.told) {
        await client.query(
          `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, 'delivery_location_confirmed', $3)`,
          [order.customer_id, id, message],
        );
      }
      if (order.delivery_person_id) {
        await client.query(
          `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, 'delivery_location_confirmed', $3)`,
          [order.delivery_person_id, id, message],
        );
      }
      const extraDue = requote.due;
      await client.query("COMMIT");
      void sendNotificationEmails().catch(() => undefined);
      void sendNotificationTelegrams().catch(() => undefined);
      return NextResponse.json({ ...address, latitude, longitude, extraDue });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("[mesbo] Admin location change failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The delivery location couldn't be saved. Please try again." }, { status: 500 });
  }
}
