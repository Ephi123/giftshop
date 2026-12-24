import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { allowedInCities, cityLimitOf, driverInCities, orderInCities, outsideCities } from "../../../lib/server/adminCities";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { siteOrigin } from "../../../lib/server/payments";
import { sendSms } from "../../../lib/server/sms";
import { firstError, hasErrors, validateOrderUpdate } from "../../../lib/validation";
import { owesExtraShipping } from "../../../lib/server/extraShipping";

type UpdateBody = {
  status?: unknown;
  trackingNumber?: unknown;
  deliveryPersonId?: unknown;
};

const editableStatuses = new Set(["Placed", "Processing", "Shipped"]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  const { session } = access;
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  let body: UpdateBody;
  try {
    body = (await request.json()) as UpdateBody;
  } catch {
    return NextResponse.json({ error: "Delivery update must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body.status !== "string" ||
    !editableStatuses.has(body.status) ||
    typeof body.trackingNumber !== "string" ||
    body.trackingNumber.length > 80 ||
    (body.deliveryPersonId !== null &&
      body.deliveryPersonId !== undefined &&
      (typeof body.deliveryPersonId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(body.deliveryPersonId)))
  ) {
    return NextResponse.json({ error: "Choose a valid delivery status, tracking number, and driver." }, { status: 400 });
  }
  const updateErrors = validateOrderUpdate({
    status: body.status,
    driverId: typeof body.deliveryPersonId === "string" ? body.deliveryPersonId : "",
    trackingNumber: body.trackingNumber,
  });
  if (hasErrors(updateErrors)) {
    return NextResponse.json({ error: firstError(updateErrors) }, { status: 400 });
  }

  await ensureSchema();
  // An admin limited to cities changes only orders going there, and gives them only to drivers there.
  const cities = cityLimitOf(session);
  if (!(await allowedInCities(cities, orderInCities("$2", "$1::uuid"), id))) {
    return NextResponse.json({ error: outsideCities }, { status: 403 });
  }
  if (typeof body.deliveryPersonId === "string" && !(await allowedInCities(cities, driverInCities("$1::uuid", "$2"), body.deliveryPersonId))) {
    return NextResponse.json({ error: "Choose a delivery person who works in your cities." }, { status: 403 });
  }
  const client = await getDb().connect();
  // Set when the order goes to a new delivery person: they're texted after saving.
  let newDriverPhone: string | null = null;
  let orderNumber = "";
  try {
    await client.query("BEGIN");
    const current = await client.query<{
      status: string;
      tracking_number: string | null;
      customer_id: string;
      order_number: string;
      delivery_person_id: string | null;
    }>(
      "SELECT status, tracking_number, customer_id::text, order_number, delivery_person_id::text FROM orders WHERE id = $1 FOR UPDATE",
      [id],
    );
    if (!current.rows[0]) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }
    if (current.rows[0].status === "delivered") {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Delivered orders cannot be edited or reopened." },
        { status: 409 },
      );
    }
    // Only a service, no products: there is nothing for a delivery person to bring.
    if (body.deliveryPersonId || body.status === "Shipped") {
      const things = await client.query("SELECT 1 FROM order_items WHERE order_id = $1 AND NOT is_service LIMIT 1", [id]);
      if (!things.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "This order is only a service: there is nothing to deliver." }, { status: 400 });
      }
    }
    // The delivery spot moved farther after payment: the buyer pays the difference first.
    if (body.status === "Shipped" && await owesExtraShipping(id, client)) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "The buyer still has to pay the extra shipping for the new location. It can ship once it's paid." }, { status: 409 });
    }
    if (body.deliveryPersonId) {
      const driver = await client.query(
        `SELECT 1 FROM delivery_profiles
          JOIN user_roles ON user_roles.user_id = delivery_profiles.user_id
         WHERE delivery_profiles.user_id = $1
           AND delivery_profiles.active = true
           AND user_roles.role = 'delivery'`,
        [body.deliveryPersonId],
      );
      if (!driver.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Choose an approved, active delivery person." }, { status: 400 });
      }
    }

    await client.query(
      `UPDATE orders
          SET status = $2, tracking_number = $3, delivery_person_id = $4,
              -- A different (or no) delivery person has to accept the order again,
              -- and the live-tracking steps start over.
              delivery_accepted_at = CASE WHEN delivery_person_id IS NOT DISTINCT FROM $4::uuid THEN delivery_accepted_at END,
              driver_nearby_at = CASE WHEN delivery_person_id IS NOT DISTINCT FROM $4::uuid THEN driver_nearby_at END,
              driver_arrived_at = CASE WHEN delivery_person_id IS NOT DISTINCT FROM $4::uuid THEN driver_arrived_at END,
              delivery_assigned_at = CASE
                WHEN delivery_person_id IS NOT DISTINCT FROM $4::uuid THEN delivery_assigned_at
                WHEN $4::uuid IS NULL THEN NULL
                ELSE now() END
        WHERE id = $1`,
      [
        id,
        body.status.toLowerCase(),
        body.trackingNumber.trim() || null,
        body.deliveryPersonId || null,
      ],
    );
    const newDriver = body.deliveryPersonId && body.deliveryPersonId !== current.rows[0].delivery_person_id
      ? body.deliveryPersonId : null;
    if (newDriver) {
      orderNumber = current.rows[0].order_number;
      const driver = await client.query<{ phone_e164: string }>(
        "SELECT phone_e164 FROM delivery_profiles WHERE user_id = $1",
        [newDriver],
      );
      newDriverPhone = driver.rows[0]?.phone_e164 || null;
      // Kept in the order's history, so Admin → Activity shows who gave it to whom.
      await client.query(
        `INSERT INTO order_status_events (order_id, previous_status, status, tracking_number, note, changed_by)
         VALUES ($1, $2, $2, $3, $4, $5)`,
        [id, current.rows[0].status, current.rows[0].tracking_number, `driver:${newDriver}`, session.user.id],
      );
      await client.query(
        `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
         VALUES ($1, $2, 'delivery_assigned', $3)`,
        [newDriver, id, `New delivery for you: order ${orderNumber}. Accept it when you pick up the parcel.`],
      );
      await client.query(
        `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
         VALUES ($1, $2, 'delivery_assigned', $3)`,
        [current.rows[0].customer_id, id, `A delivery person has been assigned to order ${orderNumber}.`],
      );
    }
    const trackingNumber = body.trackingNumber.trim() || null;
    const statusChanged = current.rows[0].status !== body.status.toLowerCase();
    const trackingChanged = current.rows[0].tracking_number !== trackingNumber;
    if (statusChanged || trackingChanged) {
      await client.query(
        `INSERT INTO order_status_events
           (order_id, previous_status, status, tracking_number, changed_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          id,
          current.rows[0].status,
          statusChanged ? body.status.toLowerCase() : current.rows[0].status,
          trackingNumber,
          session.user.id,
        ],
      );
      const updateMessage = statusChanged
        ? `Order ${current.rows[0].order_number} is now ${body.status}.`
        : `Tracking information for order ${current.rows[0].order_number} was updated.`;
      const trackingNote = trackingNumber
        ? ` Tracking number: ${trackingNumber}.`
        : "";
      await client.query(
        `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
         VALUES ($1, $2, 'order_status_updated', $3)`,
        [
          current.rows[0].customer_id,
          id,
          `${updateMessage}${trackingNote}`,
        ],
      );
    }
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "The delivery update could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }

  // After saving: an SMS problem must not undo the assignment.
  let driverTexted = false;
  if (newDriverPhone) {
    driverTexted = await sendSms(
      newDriverPhone,
      `Mesob: new delivery for you, order ${orderNumber}. Open ${siteOrigin(request)}/delivery to see the address and accept it when you pick up the parcel.`,
    ).then(() => true, () => false);
  }
  return NextResponse.json({ updated: true, driverTexted });
}