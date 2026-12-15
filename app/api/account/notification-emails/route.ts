import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";

// The signed-in person's "Email me my notifications" and "Send them on Telegram" settings.
// telegram is null when the account isn't linked to Telegram.

export async function GET() {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    const result = await getDb().query<{ email: boolean | null; telegram: boolean | null; linked: boolean }>(
      `SELECT profiles.notification_emails AS email, profiles.telegram_notifications AS telegram,
              EXISTS (SELECT 1 FROM auth_identities identities
                       WHERE identities.user_id = users.id AND identities.provider = 'telegram') AS linked
         FROM app_users users LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
        WHERE users.id = $1`,
      [access.session.user.id],
    );
    const row = result.rows[0];
    return NextResponse.json({
      notificationEmails: row?.email ?? true,
      telegram: row?.linked ? row.telegram ?? true : null,
    });
  } catch {
    return NextResponse.json({ error: "Your email setting could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const body: unknown = await request.json().catch(() => null);
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const column = typeof record.telegram === "boolean" ? "telegram_notifications" : typeof record.on === "boolean" ? "notification_emails" : null;
  const on = typeof record.telegram === "boolean" ? record.telegram : record.on;
  if (!column) return NextResponse.json({ error: "Choose on or off." }, { status: 400 });
  try {
    await ensureSchema();
    await getDb().query(
      `INSERT INTO customer_profiles (user_id, ${column}) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET ${column} = EXCLUDED.${column}`,
      [access.session.user.id, on],
    );
    return NextResponse.json(column === "telegram_notifications" ? { telegram: on } : { notificationEmails: on });
  } catch {
    return NextResponse.json({ error: "Your email setting could not be saved." }, { status: 500 });
  }
}
