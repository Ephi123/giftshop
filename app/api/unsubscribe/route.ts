import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../lib/server/db";
import { checkUnsubscribeKey } from "../../lib/server/saleAnnouncement";

// POST ?u=<customer>&k=<key from the email>: stop sale emails, or with &on=1 get them
// again. No sign-in: mail apps call this for their own "Unsubscribe" button.

export async function POST(request: Request) {
  const query = new URL(request.url).searchParams;
  const userId = query.get("u") || "";
  if (!/^[0-9a-f-]{36}$/.test(userId) || !checkUnsubscribeKey(userId, query.get("k") || "")) {
    return NextResponse.json({ error: "This link isn't valid. Open it from the email again." }, { status: 400 });
  }
  const wanted = query.get("on") === "1";
  try {
    await ensureSchema();
    await getDb().query("UPDATE customer_profiles SET sale_emails = $2 WHERE user_id = $1", [userId, wanted]);
    return NextResponse.json({ saleEmails: wanted });
  } catch {
    return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  }
}
