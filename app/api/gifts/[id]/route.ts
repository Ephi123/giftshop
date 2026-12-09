import { scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { requireRoles } from "../../../lib/server/access";
import { normalizePhone } from "../../../lib/server/accounts";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { createGiftReplyToken, listGiftReplies } from "../../../lib/server/giftReplies";
import { listGiftItems } from "../../../lib/server/giftItems";
import { validateGiftPasswordEntry } from "../../../lib/validation";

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
  sender_name: string;
  customer_id: string;
  order_number: string;
  opened_at: Date | null;
};

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "Someone special";
}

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
  await ensureSchema();
  const result = await getDb().query<GiftRow>(
    `SELECT gifts.id::text, gifts.recipient_name, gifts.note, gifts.password_hash,
            gifts.unlock_at, gifts.media_type, gifts.media_content_type,
            gifts.media_file_name, gifts.media_data_base64,
            deliveries.phone AS recipient_phone,
            senders.display_name AS sender_name, orders.customer_id::text AS customer_id,
            orders.order_number, gifts.opened_at
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
       JOIN app_users senders ON senders.id = orders.customer_id
      WHERE gifts.id = $1 AND deliveries.phone = $2 AND orders.payment_status IN ('paid', 'unpaid')`,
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
      senderName: firstName(result.gift.sender_name),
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
      typeof body.password !== "string" || validateGiftPasswordEntry(body.password)) {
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
    if (!gift.opened_at) {
      const opened = await client.query(
        "UPDATE gifts SET opened_at = now() WHERE id = $1 AND opened_at IS NULL RETURNING id",
        [gift.id],
      );
      if (opened.rowCount) {
        // Notifications must never stop the recipient from seeing their message.
        await client.query("SAVEPOINT gift_opened_notification");
        try {
          await client.query(
            `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
             SELECT $1, gifts.order_id, 'gift_opened', $2 FROM gifts WHERE gifts.id = $3`,
            [gift.customer_id, `${gift.recipient_name} opened your gift message for order ${gift.order_number}.`, gift.id],
          );
          await client.query(
            `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
             SELECT 'admin', gifts.order_id, 'gift_opened', $1 FROM gifts WHERE gifts.id = $2`,
            [`The recipient opened the gift message on order ${gift.order_number}.`, gift.id],
          );
          await client.query("RELEASE SAVEPOINT gift_opened_notification");
        } catch (notificationError) {
          await client.query("ROLLBACK TO SAVEPOINT gift_opened_notification");
          console.error("[mesbo] Gift-opened notification skipped:", notificationError instanceof Error ? notificationError.message : notificationError);
        }
      }
    }
    await client.query("COMMIT");
    const [replies, items] = await Promise.all([
      listGiftReplies(getDb(), gift.id).catch(() => []),
      listGiftItems(getDb(), gift.id).catch(() => []),
    ]);
    return NextResponse.json({
      replyToken: createGiftReplyToken(gift.id),
      replies,
      items,
      senderName: firstName(gift.sender_name),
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
