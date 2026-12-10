import { NextResponse } from "next/server";
import { requireRoles } from "../../../lib/server/access";
import { getDb } from "../../../lib/server/db";
import { firstError, hasErrors, validateOrderUpdate } from "../../../lib/validation";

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
  const access = await requireRoles("admin");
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

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const current = await client.query<{
      status: string;
      tracking_number: string | null;
      customer_id: string;
      order_number: string;
    }>(
      "SELECT status, tracking_number, customer_id::text, order_number FROM orders WHERE id = $1 FOR UPDATE",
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
              -- A different (or no) delivery person has to accept the order again.
              delivery_accepted_at = CASE WHEN delivery_person_id IS NOT DISTINCT FROM $4::uuid THEN delivery_accepted_at END
        WHERE id = $1`,
      [
        id,
        body.status.toLowerCase(),
        body.trackingNumber.trim() || null,
        body.deliveryPersonId || null,
      ],
    );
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
    return NextResponse.json({ updated: true });
  } catch {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "The delivery update could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}