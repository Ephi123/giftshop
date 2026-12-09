import { scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { requireRoles } from "../../../lib/server/access";
import { normalizePhone } from "../../../lib/server/accounts";
import { getDb } from "../../../lib/server/db";

const scrypt = promisify(scryptCallback);

type GiftRow = {
  id: string;
  recipient_name: string;
  note: string;
  password_hash: string;
  unlock_at: Date;
  media_type: "video" | "audio";
  media_content_type: string;
  media_file_name: string;
  media_data_base64: string;
  recipient_phone: string;
};

async function findRecipientGift(id: string) {
  const access = await requireRoles("customer");
  if (!access.ok) return { response: access.response };
  const { session } = access;
  if (!session.user.phoneVerified || !session.user.phone) {
    return { response: NextResponse.json({ error: "Sign in with a verified recipient phone number." }, { status: 403 }) };
  }
  let phone: string;
  try {
    phone = normalizePhone(session.user.phone);
  } catch {
    return { response: NextResponse.json({ error: "A verified recipient phone number is required." }, { status: 403 }) };
  }
  const result = await getDb().query<GiftRow>(
    `SELECT gifts.id::text, gifts.recipient_name, gifts.note, gifts.password_hash,
            gifts.unlock_at, gifts.media_type, gifts.media_content_type,
            gifts.media_file_name, gifts.media_data_base64,
            deliveries.phone AS recipient_phone
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
      WHERE gifts.id = $1 AND deliveries.phone = $2`,
    [id, phone],
  );
  const gift = result.rows[0];
  if (!gift) {
    return { response: NextResponse.json({ error: "This gift is not available for this recipient account." }, { status: 404 }) };
  }
  return { gift, userId: session.user.id };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  }
  try {
    const result = await findRecipientGift(id);
    if ("response" in result) return result.response;
    return NextResponse.json({
      id: result.gift.id,
      recipient: result.gift.recipient_name,
      unlockAt: new Date(result.gift.unlock_at).toISOString(),
      mediaType: result.gift.media_type,
      mediaName: result.gift.media_file_name,
    });
  } catch {
    return NextResponse.json({ error: "The gift could not be loaded." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || !("password" in body) ||
      typeof body.password !== "string" || body.password.length < 1 || body.password.length > 200) {
    return NextResponse.json({ error: "Enter the gift password." }, { status: 400 });
  }
  try {
    const result = await findRecipientGift(id);
    if ("response" in result) return result.response;
    const { gift, userId } = result;
    const client = await getDb().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [gift.id, userId]);
      const attempts = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM gift_unlock_attempts
          WHERE gift_id = $1 AND user_id = $2
            AND attempted_at > now() - interval '1 hour'`,
        [gift.id, userId],
      );
      if (Number(attempts.rows[0]?.count || 0) >= 5) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Too many incorrect passwords. Try again in an hour." }, { status: 429 });
      }
    if (Date.now() < new Date(gift.unlock_at).getTime()) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This message isn't ready to open yet." }, { status: 403 });
    }
    const [saltHex, hashHex] = gift.password_hash.split(":");
    if (!/^[0-9a-f]{32}$/i.test(saltHex || "") || !/^[0-9a-f]{128}$/i.test(hashHex || "")) {
      throw new Error("Stored gift password hash is invalid.");
    }
    const candidate = await scrypt(body.password, Buffer.from(saltHex, "hex"), 64) as Buffer;
    const expected = Buffer.from(hashHex, "hex");
    if (!timingSafeEqual(candidate, expected)) {
      await client.query(
        "INSERT INTO gift_unlock_attempts (gift_id, user_id) VALUES ($1, $2)",
        [gift.id, userId],
      );
      await client.query("COMMIT");
      return NextResponse.json({ error: "That password doesn't match. Try again." }, { status: 403 });
    }
    await client.query("COMMIT");
    return NextResponse.json({
      recipient: gift.recipient_name,
      note: gift.note,
      mediaType: gift.media_type,
      mediaName: gift.media_file_name,
      mediaData: `data:${gift.media_content_type};base64,${gift.media_data_base64}`,
    });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch {
    return NextResponse.json({ error: "The gift could not be unlocked." }, { status: 500 });
  }
}
