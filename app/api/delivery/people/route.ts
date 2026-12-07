import { NextResponse } from "next/server";
import { auth } from "../../../../auth";
import { getDb } from "../../../lib/server/db";

export async function GET() {
  const session = await auth();
  if (!session?.user?.roles.includes("admin")) {
    return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
  }
  try {
    const result = await getDb().query(
      `SELECT users.id::text, users.display_name AS name, profiles.phone_e164 AS phone,
              profiles.active
         FROM delivery_profiles profiles
         JOIN app_users users ON users.id = profiles.user_id
         JOIN user_roles ON user_roles.user_id = profiles.user_id
        WHERE user_roles.role = 'delivery'
        ORDER BY profiles.active, users.display_name`,
    );
    return NextResponse.json(result.rows);
  } catch {
    return NextResponse.json({ error: "Delivery people could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.roles.includes("admin")) {
    return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body !== "object" || body === null ||
    !("userId" in body) || typeof body.userId !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(body.userId) ||
    !("active" in body) || typeof body.active !== "boolean"
  ) {
    return NextResponse.json({ error: "A delivery person and approval state are required." }, { status: 400 });
  }
  try {
    const result = await getDb().query(
      `UPDATE delivery_profiles SET active = $2
        WHERE user_id = $1 RETURNING user_id`,
      [body.userId, body.active],
    );
    if (!result.rowCount) {
      return NextResponse.json({ error: "Delivery application not found." }, { status: 404 });
    }
    return NextResponse.json({ updated: true });
  } catch {
    return NextResponse.json({ error: "The delivery approval could not be saved." }, { status: 500 });
  }
}
