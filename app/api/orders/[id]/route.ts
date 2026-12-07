import { NextResponse } from "next/server";
import { auth } from "../../../../auth";
import { getDb } from "../../../lib/server/db";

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
  const session = await auth();
  if (!session?.user?.roles.includes("admin")) {
    return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
  }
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

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const current = await client.query<{ status: string }>(
      "SELECT status FROM orders WHERE id = $1 FOR UPDATE",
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
          SET status = $2, tracking_number = $3, delivery_person_id = $4
        WHERE id = $1`,
      [
        id,
        body.status.toLowerCase(),
        body.trackingNumber.trim() || null,
        body.deliveryPersonId || null,
      ],
    );
    if (current.rows[0].status !== body.status.toLowerCase()) {
      await client.query(
        `INSERT INTO order_status_events
           (order_id, previous_status, status, tracking_number, changed_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          id,
          current.rows[0].status,
          body.status.toLowerCase(),
          body.trackingNumber.trim() || null,
          session.user.id,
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
