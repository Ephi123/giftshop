import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { createDeliveryAccount } from "../../../lib/server/accounts";
import { getDb } from "../../../lib/server/db";

export async function POST(request: Request) {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body !== "object" || body === null ||
    !("name" in body) || typeof body.name !== "string" ||
    !("email" in body) || typeof body.email !== "string" ||
    !("phone" in body) || typeof body.phone !== "string" ||
    !("password" in body) || typeof body.password !== "string"
  ) {
    return NextResponse.json({ error: "Name, email, phone, and a temporary password are required." }, { status: 400 });
  }
  try {
    const account = await createDeliveryAccount(body.name, body.email, body.phone, body.password);
    return NextResponse.json({ created: true, account }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Enter ") || message.startsWith("Choose ") || message.startsWith("Use a different")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    if (message.startsWith("An account already uses")) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    return NextResponse.json({ error: "The delivery account could not be created." }, { status: 500 });
  }
}

export async function GET() {
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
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
  const access = await requireAdmin("orders");
  if (!access.ok) return access.response;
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
