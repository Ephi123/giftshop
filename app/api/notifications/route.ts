import { NextResponse } from "next/server";
import { requireRoles } from "../../lib/server/access";
import { getDb } from "../../lib/server/db";

export async function GET(request: Request) {
  const access = await requireRoles("customer", "admin", "delivery", "service_owner");
  if (!access.ok) return access.response;
  const { session } = access;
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
            AND (recipient_user_id = $1 OR recipient_role = ANY($2::account_role[]))`,
        [session.user.id, session.user.roles],
      );
      return NextResponse.json(result.rows[0]);
    }

    const result = await getDb().query(
      `SELECT id::text, order_id::text AS "orderId", event_type AS "eventType",
              message, message_am AS "messageAm", created_at AS "createdAt", read_at AS "readAt"
         FROM user_notifications
        WHERE recipient_user_id = $1 OR recipient_role = ANY($2::account_role[])
        ORDER BY created_at DESC LIMIT 50`,
      [session.user.id, session.user.roles],
    );
    return NextResponse.json(result.rows);
  } catch (error) {
    console.error("Failed to load notifications:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Notifications could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireRoles("customer", "admin", "delivery", "service_owner");
  if (!access.ok) return access.response;
  const { session } = access;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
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
