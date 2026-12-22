import { NextResponse } from "next/server";
import { broadcastLimits, fromMesob, fromMesobAm, isAudience, type BroadcastAudience, type MessagePerson } from "../../../lib/broadcasts";
import { requireFullAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";

// Admin → Send a message (super admins only): who would get it, what was sent, and sending. It goes to
// groups or to particular people, and always shows as from Mesob, not from the admin who wrote it.

/** Active accounts in a group. param: the groups (text[]); "everyone" is every active account. */
const peopleSql = (param = "$1") => `
  SELECT users.id FROM app_users users
   WHERE users.account_status = 'active'
     AND ('everyone' = ANY(${param}::text[])
       OR ('customers' = ANY(${param}::text[]) AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = users.id AND r.role = 'customer'))
       OR ('team' = ANY(${param}::text[]) AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = users.id AND r.role = 'admin'))
       OR ('delivery' = ANY(${param}::text[]) AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = users.id AND r.role = 'delivery'))
       OR ('shop_owners' = ANY(${param}::text[]) AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = users.id AND r.role = 'shop_owner'))
       OR ('service_owners' = ANY(${param}::text[]) AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = users.id AND r.role = 'service_owner'))
       OR ('dealers' = ANY(${param}::text[]) AND EXISTS (SELECT 1 FROM dealer_profiles d WHERE d.user_id = users.id AND d.status = 'approved')))`;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Active accounts whose name, email or phone matches, for choosing particular people. */
async function findPeople(query: string): Promise<MessagePerson[]> {
  const like = `%${query.toLowerCase().replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
  const digits = query.replace(/\D/g, "").replace(/^0/, "");
  const found = await getDb().query<MessagePerson>(
    `SELECT users.id::text, users.display_name AS name,
            COALESCE(profiles.email, profiles.phone_e164) AS contact,
            COALESCE((SELECT array_agg(r.role::text ORDER BY r.role::text) FROM user_roles r WHERE r.user_id = users.id), '{}') AS roles
       FROM app_users users LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
      WHERE users.account_status = 'active'
        AND (lower(users.display_name) LIKE $1 OR lower(COALESCE(profiles.email, '')) LIKE $1
             OR ($2 <> '' AND COALESCE(profiles.phone_e164, '') LIKE '%' || $2 || '%'))
      ORDER BY users.display_name LIMIT 8`,
    [like, digits.length >= 3 ? digits : ""],
  );
  return found.rows;
}

const text = (value: unknown) => (typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "");

export async function GET(request: Request) {
  const access = await requireFullAdmin();
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    const find = (new URL(request.url).searchParams.get("find") || "").trim().slice(0, 80);
    if (find) {
      if (find.length < 2) return NextResponse.json({ people: [] }, { headers: { "Cache-Control": "no-store" } });
      return NextResponse.json({ people: await findPeople(find) }, { headers: { "Cache-Control": "no-store" } });
    }
    const db = getDb();
    const groups = ["everyone", "customers", "team", "delivery", "shop_owners", "service_owners", "dealers"];
    const counts: Record<string, number> = {};
    for (const group of groups) {
      counts[group] = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${peopleSql()}) people`, [[group]])).rows[0].n;
    }
    const history = await db.query(
      `SELECT broadcasts.id::text, broadcasts.audiences, broadcasts.message, broadcasts.message_am AS "messageAm",
              broadcasts.recipients, sender.display_name AS "sentBy",
              (SELECT array_agg(person.display_name ORDER BY person.display_name) FROM app_users person
                WHERE person.id = ANY(broadcasts.people)) AS people, broadcasts.created_at AS "createdAt"
         FROM admin_broadcasts broadcasts LEFT JOIN app_users sender ON sender.id = broadcasts.sent_by
        ORDER BY broadcasts.created_at DESC LIMIT 30`,
    );
    return NextResponse.json({ counts, history: history.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Failed to load messages:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The messages could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireFullAdmin();
  if (!access.ok) return access.response;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send the message as JSON." }, { status: 400 });
  }
  const everyone = body.everyone === true;
  const audiences: BroadcastAudience[] = Array.isArray(body.audiences) ? [...new Set(body.audiences.filter(isAudience))] : [];
  // Particular people instead of groups.
  const people: string[] = Array.isArray(body.people)
    ? [...new Set(body.people.filter((id): id is string => typeof id === "string" && uuidPattern.test(id)))]
    : [];
  const toPeople = people.length > 0;
  if (people.length > broadcastLimits.people) {
    return NextResponse.json({ error: `Send to at most ${broadcastLimits.people} people at once, or choose a group.` }, { status: 400 });
  }
  if (!toPeople && !everyone && !audiences.length) return NextResponse.json({ error: "Choose who gets the message." }, { status: 400 });
  const message = text(body.message);
  const messageAm = text(body.messageAm);
  if (!message) return NextResponse.json({ error: "Write the message." }, { status: 400 });
  if (message.length > broadcastLimits.message || messageAm.length > broadcastLimits.message) {
    return NextResponse.json({ error: `Keep the message under ${broadcastLimits.message} characters.` }, { status: 400 });
  }
  const groups = toPeople ? ["people"] : everyone ? ["everyone"] : audiences;
  const client = await getDb().connect();
  try {
    await ensureSchema();
    await client.query("BEGIN");
    // One sender at a time, and a limit a day, so a slip can't flood everyone's phone.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mesob_broadcast'))");
    // Messages to people and to groups have their own daily limits.
    const limit = toPeople ? broadcastLimits.peoplePerDay : broadcastLimits.perDay;
    const today = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_broadcasts WHERE created_at > now() - interval '1 day' AND (people IS NOT NULL) = $1`,
      [toPeople],
    );
    if (today.rows[0].n >= limit) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `At most ${limit} messages ${toPeople ? "to people" : "to groups"} a day. Try again tomorrow.` }, { status: 429 });
    }
    const values = [fromMesob(message), messageAm ? fromMesobAm(messageAm) : null, access.session.user.id];
    const sent = toPeople
      ? await client.query(
          `INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am)
           SELECT users.id, 'mesob_message', $1, $2 FROM app_users users
            WHERE users.id = ANY($4::uuid[]) AND users.account_status = 'active' AND users.id <> $3`,
          [...values, people],
        )
      : await client.query(
          `INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am)
           SELECT people.id, 'mesob_message', $1, $2 FROM (${peopleSql("$4")}) people WHERE people.id <> $3`,
          [...values, groups],
        );
    const recipients = sent.rowCount ?? 0;
    if (!recipients) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: toPeople ? "None of the people you chose can get messages (suspended, or it's you)." : "Nobody is in the groups you chose yet." }, { status: 400 });
    }
    await client.query(
      "INSERT INTO admin_broadcasts (sent_by, audiences, message, message_am, recipients, people) VALUES ($1, $2, $3, $4, $5, $6)",
      [access.session.user.id, groups, message, messageAm || null, recipients, toPeople ? people : null],
    );
    await client.query("COMMIT");
    return NextResponse.json({ recipients }, { status: 201 });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Failed to send a message:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The message could not be sent. Please try again." }, { status: 500 });
  } finally {
    client.release();
  }
}
