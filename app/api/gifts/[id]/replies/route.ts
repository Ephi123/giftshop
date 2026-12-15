import { NextResponse } from "next/server";
import { publicSiteUrl } from "../../../../lib/giftLink";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { listGiftReplies, verifyGiftReplyToken } from "../../../../lib/server/giftReplies";
import { sendSms } from "../../../../lib/server/sms";
import { firstError, hasErrors, limits, validateGiftReply } from "../../../../lib/validation";
import { newKey, putFile, storageEnabled } from "../../../../lib/server/storage";

// The recipient's thank-you: after opening the gift they write a few words or
// record a voice message (up to 5 minutes) back. Opening the gift gave them a
// signed reply token, so no password or session is needed here.

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GiftRow = {
  id: string;
  opened_at: Date | null;
  recipient_name: string;
  order_id: string;
  order_number: string;
  customer_id: string;
  sender_phone: string | null;
};

function field(body: unknown, name: string): string {
  if (typeof body !== "object" || body === null || !(name in body)) return "";
  const value = (body as Record<string, unknown>)[name];
  return typeof value === "string" ? value : "";
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Your thank-you couldn't be read. Try a shorter recording." }, { status: 400 });
  }
  if (!verifyGiftReplyToken(id, field(body, "token"))) {
    return NextResponse.json(
      { error: "For your privacy this page timed out. Open your gift message again, then send your thank-you.", expired: true },
      { status: 401 },
    );
  }

  const note = field(body, "note").trim();
  const mediaData = field(body, "mediaData");
  const hasMedia = mediaData !== "";
  const mediaName = field(body, "mediaName").replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 120) || "thank-you";
  const contentType = hasMedia ? mediaData.match(/^data:(audio\/[a-z0-9.+-]+)(?:;[a-z0-9=.+-]+)*;base64,/i)?.[1]?.toLowerCase() : undefined;
  const base64 = hasMedia ? mediaData.slice(mediaData.indexOf(",") + 1) : "";
  const size = contentType ? Buffer.byteLength(base64, "base64") : 0;
  if (hasMedia && (!contentType || !/^[A-Za-z0-9+/]+=*$/.test(base64))) {
    return NextResponse.json({ error: "Choose a voice recording (MP3, M4A, WAV, OGG, WEBM)." }, { status: 400 });
  }
  const errors = validateGiftReply({ note, media: hasMedia && contentType ? { type: contentType, size } : null });
  if (hasErrors(errors)) return NextResponse.json({ error: firstError(errors) }, { status: 400 });
  await ensureSchema();
  const client = await getDb().connect();
  let gift: GiftRow | undefined;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('gift-reply'), hashtext($1))", [id]);
    const result = await client.query<GiftRow>(
      `SELECT gifts.id::text, gifts.opened_at, gifts.recipient_name, orders.id::text AS order_id,
              orders.order_number, orders.customer_id::text AS customer_id,
              profiles.phone_e164 AS sender_phone
         FROM gifts
         JOIN orders ON orders.id = gifts.order_id
         LEFT JOIN customer_profiles profiles ON profiles.user_id = orders.customer_id
        WHERE gifts.id = $1`,
      [id],
    );
    gift = result.rows[0];
    if (!gift || !gift.opened_at) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Open your gift message first." }, { status: 403 });
    }
    const count = await client.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM gift_replies WHERE gift_id = $1", [id]);
    if (Number(count.rows[0]?.count || 0) >= limits.giftRepliesPerGift) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `You've already sent ${limits.giftRepliesPerGift} thank-you messages for this gift.` }, { status: 409 });
    }
    // With Cloudflare R2 set up, the recording goes there (private) and only its key stays here.
    const mediaKey = hasMedia && storageEnabled() && contentType
      ? await putFile("private", newKey("replies", contentType), Buffer.from(base64, "base64"), contentType)
      : null;
    await client.query(
      `INSERT INTO gift_replies (gift_id, note, media_type, media_content_type, media_file_name, media_data_base64, media_storage_key, media_size_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      hasMedia ? [id, note, "audio", contentType, mediaName, mediaKey ? null : base64, mediaKey, size] : [id, note, null, null, null, null, null, null],
    );

    // Notifications must never stop the thank-you from being saved.
    await client.query("SAVEPOINT gift_reply_notification");
    try {
      const kind = hasMedia ? "voice" : "written";
      await client.query(
        `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
         VALUES ($1, $2, 'gift_replied', $3)`,
        [gift.customer_id, gift.order_id, `${gift.recipient_name} sent you a thank-you ${kind} message for order ${gift.order_number}.`],
      );
      await client.query(
        `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
         VALUES ('admin', $1, 'gift_replied', $2)`,
        [gift.order_id, `The recipient sent a thank-you ${kind} message on order ${gift.order_number}.`],
      );
      await client.query("RELEASE SAVEPOINT gift_reply_notification");
    } catch (notificationError) {
      await client.query("ROLLBACK TO SAVEPOINT gift_reply_notification");
      console.error("[mesbo] Gift-reply notification skipped:", notificationError instanceof Error ? notificationError.message : notificationError);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Gift reply failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your thank-you couldn't be sent. Please try again." }, { status: 500 });
  } finally {
    client.release();
  }

  // The SMS goes out after the reply is saved; an SMS failure must not undo it.
  if (gift.sender_phone) {
    const origin = publicSiteUrl(process.env.AUTH_URL || new URL(request.url).origin);
    await sendSms(
      gift.sender_phone,
      `Mesbo: ${gift.recipient_name} sent you a thank-you ${hasMedia ? "voice message" : "note"} for your gift. See it in My orders: ${origin}/account/orders`,
    ).catch((smsError: unknown) => {
      console.error("[mesbo] Gift-reply SMS failed:", smsError instanceof Error ? smsError.message : smsError);
    });
  }
  const replies = await listGiftReplies(getDb(), id).catch(() => []);
  return NextResponse.json({ replies }, { status: 201 });
}
