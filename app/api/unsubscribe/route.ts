import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../lib/server/db";
import { checkNotificationStopKey } from "../../lib/server/notificationEmails";
import { checkUnsubscribeKey } from "../../lib/server/saleAnnouncement";

// POST ?u=<person>&k=<key from the email>: stop the emails, or with &on=1 get them again.
// &kind=notifications is for the notification emails; without it, the sale emails.
// No sign-in: mail apps call this for their own "Unsubscribe" button.

export async function POST(request: Request) {
  const query = new URL(request.url).searchParams;
  const userId = query.get("u") || "";
  const notifications = query.get("kind") === "notifications";
  const key = query.get("k") || "";
  const valid = notifications ? checkNotificationStopKey(userId, key) : checkUnsubscribeKey(userId, key);
  if (!/^[0-9a-f-]{36}$/.test(userId) || !valid) {
    return NextResponse.json({ error: "This link isn't valid. Open it from the email again." }, { status: 400 });
  }
  const wanted = query.get("on") === "1";
  try {
    await ensureSchema();
    if (notifications) {
      await getDb().query(
        `INSERT INTO customer_profiles (user_id, notification_emails) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET notification_emails = EXCLUDED.notification_emails`,
        [userId, wanted],
      );
      return NextResponse.json({ notificationEmails: wanted });
    }
    await getDb().query("UPDATE customer_profiles SET sale_emails = $2 WHERE user_id = $1", [userId, wanted]);
    return NextResponse.json({ saleEmails: wanted });
  } catch {
    return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  }
}
