import { NextResponse } from "next/server";
import { requireRoles } from "../../lib/server/access";
import { getDb } from "../../lib/server/db";
import { canAdmin } from "../../lib/adminAccess";
import { hiddenAdminEvents } from "../../lib/notificationAreas";
import { cityLimitOf, orderInCities } from "../../lib/server/adminCities";

// An admin limited to cities doesn't get the admins' news about orders elsewhere.
const otherCityOrder = `($5::uuid[] IS NOT NULL AND recipient_role = 'admin' AND order_id IS NOT NULL AND NOT ${orderInCities("$5", "user_notifications.order_id")})`;

export async function GET(request: Request) {
  const access = await requireRoles("customer", "admin", "delivery", "service_owner", "shop_owner");
  if (!access.ok) return access.response;
  const { session } = access;
  // An admin without orders in their access doesn't get the admins' order news.
  const hideOrders = session.user.roles.includes("admin") && !canAdmin(session.user, "orders");
  // …nor the news of other parts of Admin (a full admin sees everything).
  const hiddenEvents = session.user.roles.includes("admin") ? hiddenAdminEvents((area) => canAdmin(session.user, area)) : [];
  const cities = cityLimitOf(session);
  try {
    if (new URL(request.url).searchParams.get("summary") === "1") {
      const result = await getDb().query<{ unreadCount: number; newReplies: number }>(
        `SELECT count(*)::int AS "unreadCount",
                (SELECT count(*)::int
                   FROM gift_replies replies
                   JOIN gifts ON gifts.id = replies.gift_id
                   JOIN orders ON orders.id = gifts.order_id
                  WHERE orders.customer_id = $1 AND orders.payment_status <> 'cancelled'
                    AND replies.seen_at IS NULL) AS "newReplies"
           FROM user_notifications
          WHERE read_at IS NULL
            AND (recipient_user_id = $1 OR recipient_role = ANY($2::account_role[]))
            AND NOT ($3 AND recipient_role = 'admin' AND order_id IS NOT NULL)
            AND NOT (recipient_role = 'admin' AND event_type = ANY($4::text[]))
            AND NOT ${otherCityOrder}`,
        [session.user.id, session.user.roles, hideOrders, hiddenEvents, cities],
      );
      return NextResponse.json(result.rows[0]);
    }

    const result = await getDb().query(
      `SELECT id::text, order_id::text AS "orderId", event_type AS "eventType", recipient_role::text AS "forRole",
              message, message_am AS "messageAm", created_at AS "createdAt", read_at AS "readAt"
         FROM user_notifications
        WHERE (recipient_user_id = $1 OR recipient_role = ANY($2::account_role[]))
          AND NOT ($3 AND recipient_role = 'admin' AND order_id IS NOT NULL)
          AND NOT (recipient_role = 'admin' AND event_type = ANY($4::text[]))
          AND NOT ${otherCityOrder}
        ORDER BY created_at DESC LIMIT 50`,
      [session.user.id, session.user.roles, hideOrders, hiddenEvents, cities],
    );
    return NextResponse.json(result.rows);
  } catch (error) {
    console.error("Failed to load notifications:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Notifications could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireRoles("customer", "admin", "delivery", "service_owner", "shop_owner");
  if (!access.ok) return access.response;
  const { session } = access;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  // { all: true }: everything this account was told is read now.
  if (typeof body === "object" && body !== null && "all" in body && body.all === true) {
    try {
      await getDb().query(
        `UPDATE user_notifications SET read_at = now()
          WHERE read_at IS NULL AND (recipient_user_id = $1 OR recipient_role = ANY($2::account_role[]))`,
        [session.user.id, session.user.roles],
      );
      return NextResponse.json({ updated: true });
    } catch (error) {
      console.error("Failed to update notifications:", error instanceof Error ? error.message : "Unknown error");
      return NextResponse.json({ error: "Notifications could not be updated." }, { status: 500 });
    }
  }
  if (
    typeof body !== "object" || body === null ||
    !("id" in body) || typeof body.id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(body.id)
  ) {
    return NextResponse.json({ error: "A valid notification is required." }, { status: 400 });
  }
  try {
    const result = await getDb().query(
      `UPDATE user_notifications SET read_at = now()
        WHERE id = $1 AND (recipient_user_id = $2 OR recipient_role = ANY($3::account_role[]))
        RETURNING id`,
      [body.id, session.user.id, session.user.roles],
    );
    if (!result.rowCount) {
      return NextResponse.json({ error: "Notification not found." }, { status: 404 });
    }
    return NextResponse.json({ updated: true });
  } catch (error) {
    console.error("Failed to update notification:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Notification could not be updated." }, { status: 500 });
  }
}
