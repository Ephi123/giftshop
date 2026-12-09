import { scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { normalizePhone } from "../../../../lib/server/accounts";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { createGiftReplyToken, listGiftReplies } from "../../../../lib/server/giftReplies";
import { listGiftItems } from "../../../../lib/server/giftItems";
import { firstError, hasErrors, validateGiftReopen } from "../../../../lib/validation";

// Repeat access to a gift message that the recipient has already opened once
// (after verifying their phone by SMS). Later visits need only the delivery
// phone number and the gift password — no code, no account session.

const scrypt = promisify(scryptCallback);
const maxFailuresPerHour = 8;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GiftRow = {
  id: string;
  recipient_name: string;
  note: string;
  password_hash: string;
  unlock_at: Date;
  opened_at: Date | null;
  media_type: "video" | "audio";
  media_content_type: string;
  media_file_name: string;
  media_data_base64: string;
  recipient_phone: string;
  sender_name: string;
};

async function passwordMatches(password: string, encoded: string): Promise<boolean> {
  const [saltHex, hashHex] = encoded.split(":");
  if (!/^[0-9a-f]{32}$/i.test(saltHex || "") || !/^[0-9a-f]{128}$/i.test(hashHex || "")) return false;
  const candidate = await scrypt(password, Buffer.from(saltHex, "hex"), 64) as Buffer;
  const expected = Buffer.from(hashHex, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/** Public: tells the gift page whether to offer "phone + password" re-entry. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ opened: false });
  try {
    await ensureSchema();
    const result = await getDb().query<{ opened: boolean }>(
      "SELECT opened_at IS NOT NULL AS opened FROM gifts WHERE id = $1",
      [id],
    );
    return NextResponse.json({ opened: Boolean(result.rows[0]?.opened) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ opened: false });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) {
    return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const phoneInput = typeof body === "object" && body !== null && "phone" in body && typeof body.phone === "string" ? body.phone : "";
  const password = typeof body === "object" && body !== null && "password" in body && typeof body.password === "string" ? body.password : "";
  const errors = validateGiftReopen({ phone: phoneInput, password });
  if (hasErrors(errors)) return NextResponse.json({ error: firstError(errors) }, { status: 400 });
  const phone = normalizePhone(phoneInput);

  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    // Serialise attempts per gift so the rate limit can't be raced.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('gift-access'), hashtext($1))", [id]);
    const failures = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM gift_access_attempts
        WHERE gift_id = $1 AND succeeded = false AND attempted_at > now() - interval '1 hour'`,
      [id],
    );
    if (Number(failures.rows[0]?.count || 0) >= maxFailuresPerHour) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Too many incorrect tries. Please wait an hour, or verify with a text code instead." }, { status: 429 });
    }

    const result = await client.query<GiftRow>(
      `SELECT gifts.id::text, gifts.recipient_name, gifts.note, gifts.password_hash, gifts.unlock_at,
              gifts.opened_at, gifts.media_type, gifts.media_content_type, gifts.media_file_name,
              gifts.media_data_base64, deliveries.phone AS recipient_phone, senders.display_name AS sender_name
         FROM gifts
         JOIN orders ON orders.id = gifts.order_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         JOIN app_users senders ON senders.id = orders.customer_id
        WHERE gifts.id = $1 AND orders.payment_status IN ('paid', 'unpaid')`,
      [id],
    );
    const gift = result.rows[0];
    if (!gift) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
    }
    if (!gift.opened_at) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "The first time, please confirm your phone with a text code.", needsVerification: true },
        { status: 403 },
      );
    }

    // Always run the password hash, so a wrong phone and a wrong password take the same time.
    const passwordOk = await passwordMatches(password, gift.password_hash);
    const phoneOk = gift.recipient_phone === phone;
    await client.query(
      "INSERT INTO gift_access_attempts (gift_id, phone_e164, succeeded) VALUES ($1, $2, $3)",
      [id, phone, passwordOk && phoneOk],
    );
    await client.query("COMMIT");
    if (!passwordOk || !phoneOk) {
      return NextResponse.json({ error: "That phone number and password don't match this gift." }, { status: 403 });
    }
    const [replies, items] = await Promise.all([
      listGiftReplies(getDb(), gift.id).catch(() => []),
      listGiftItems(getDb(), gift.id).catch(() => []),
    ]);
    return NextResponse.json({
      replyToken: createGiftReplyToken(gift.id),
      replies,
      items,
      senderName: gift.sender_name.trim().split(/\s+/)[0] || "Someone special",
      recipient: gift.recipient_name,
      note: gift.note,
      mediaType: gift.media_type,
      mediaName: gift.media_file_name,
      mediaData: `data:${gift.media_content_type};base64,${gift.media_data_base64}`,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Gift access failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The message couldn't be opened. Please try again." }, { status: 500 });
  } finally {
    client.release();
  }
}
