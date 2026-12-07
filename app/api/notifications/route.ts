import { NextResponse } from "next/server";
import { auth } from "../../../auth";
import { getDb } from "../../lib/server/db";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in to view notifications." }, { status: 401 });
  }
  try {
    const result = await getDb().query(
      `SELECT id::text, order_id::text AS "orderId", event_type AS "eventType",
              message, created_at AS "createdAt", read_at AS "readAt"
         FROM user_notifications
        WHERE recipient_user_id = $1 OR recipient_role = ANY($2::account_role[])
        ORDER BY created_at DESC LIMIT 50`,
      [session.user.id, session.user.roles],
    );
    return NextResponse.json(result.rows);
  } catch {
    return NextResponse.json({ error: "Notifications could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in to update notifications." }, { status: 401 });
  }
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
  } catch {
    return NextResponse.json({ error: "Notification could not be updated." }, { status: 500 });
  }
}
