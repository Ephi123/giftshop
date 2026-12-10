import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { checkGiftCode, giftAccessCookie, hasGiftAccess, isSecureRequest } from "../../../lib/server/giftAccess";
import { createGiftReplyToken, listGiftReplies } from "../../../lib/server/giftReplies";
import { listGiftItems } from "../../../lib/server/giftItems";

// The recipient's gift page. Anyone with the link (the QR on the parcel or the SMS)
// sees which stage the gift is at. The gift itself opens only after the delivery
// person marks it delivered, and only for someone who has the gift code from the
// SMS (typed on the page, or remembered from the SMS link).

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GiftRow = {
  id: string;
  recipient_name: string;
  message_code: string | null;
  unlock_at: Date;
  opened_at: Date | null;
  order_status: string;
  order_number: string;
  customer_id: string;
  sender_name: string;
  sender_image: string | null;
};

export type GiftStage = "on-the-way" | "delivered" | "waiting" | "open";

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "";
}

async function loadGift(id: string): Promise<GiftRow | undefined> {
  await ensureSchema();
  const result = await getDb().query<GiftRow>(
    `SELECT gifts.id::text, gifts.recipient_name, gifts.message_code, gifts.unlock_at, gifts.opened_at,
            orders.status AS order_status, orders.order_number, orders.customer_id::text AS customer_id,
            senders.display_name AS sender_name, senders.profile_image AS sender_image
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN app_users senders ON senders.id = orders.customer_id
      WHERE gifts.id = $1 AND orders.payment_status IN ('paid', 'unpaid')`,
    [id],
  );
  return result.rows[0];
}

function stageOf(gift: GiftRow, access: boolean): GiftStage {
  if (gift.order_status !== "delivered") return "on-the-way";
  if (!access) return "delivered";
  return Date.now() < new Date(gift.unlock_at).getTime() ? "waiting" : "open";
}

function summary(gift: GiftRow, access: boolean) {
  return {
    id: gift.id,
    stage: stageOf(gift, access),
    hasCode: access,
    recipient: firstName(gift.recipient_name),
    senderName: firstName(gift.sender_name),
    unlockAt: new Date(gift.unlock_at).toISOString(),
    opened: Boolean(gift.opened_at),
  };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
  try {
    const gift = await loadGift(id);
    if (!gift) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
    return NextResponse.json(summary(gift, hasGiftAccess(request, id)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Gift load failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The gift could not be loaded." }, { status: 500 });
  }
}

/**
 * Body: { code?: string }. A correct code is remembered (cookie). Once the gift
 * is delivered and its opening time has come, the answer carries the gift.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
  let typed = "";
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && "code" in body && typeof body.code === "string") typed = body.code.slice(0, 40);
  } catch {
    // An empty body just means "open with the code I already gave".
  }

  try {
    const gift = await loadGift(id);
    if (!gift) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });

    let access = hasGiftAccess(request, id);
    let setCookie = false;
    const client = await getDb().connect();
    try {
      await client.query("BEGIN");
      if (!access) {
        if (!typed.trim()) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "Type the gift code from your SMS." }, { status: 400 });
        }
        const check = await checkGiftCode(client, id, gift.message_code, typed);
        await client.query("COMMIT");
        if (check === "locked") {
          return NextResponse.json({ error: "Too many wrong codes. Please wait an hour and try again." }, { status: 429 });
        }
        if (check === "wrong") {
          return NextResponse.json({ error: "That gift code doesn't match. Check the SMS and try again." }, { status: 403 });
        }
        access = true;
        setCookie = true;
        await client.query("BEGIN");
      }

      const stage = stageOf(gift, access);
      if (stage !== "open") {
        await client.query("ROLLBACK");
        const response = NextResponse.json(summary(gift, access));
        if (setCookie) response.headers.append("Set-Cookie", giftAccessCookie(id, isSecureRequest(request)));
        return response;
      }

      if (!gift.opened_at) {
        const opened = await client.query("UPDATE gifts SET opened_at = now() WHERE id = $1 AND opened_at IS NULL RETURNING id", [id]);
        if (opened.rowCount) {
          // Notifications must never stop the recipient from seeing their gift.
          await client.query("SAVEPOINT gift_opened_notification");
          try {
            await client.query(
              `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
               SELECT $1, gifts.order_id, 'gift_opened', $2 FROM gifts WHERE gifts.id = $3`,
              [gift.customer_id, `${gift.recipient_name} opened your gift for order ${gift.order_number}.`, id],
            );
            await client.query(
              `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
               SELECT 'admin', gifts.order_id, 'gift_opened', $1 FROM gifts WHERE gifts.id = $2`,
              [`The recipient opened the gift on order ${gift.order_number}.`, id],
            );
            await client.query("RELEASE SAVEPOINT gift_opened_notification");
          } catch (notificationError) {
            await client.query("ROLLBACK TO SAVEPOINT gift_opened_notification");
            console.error("[mesbo] Gift-opened notification skipped:", notificationError instanceof Error ? notificationError.message : notificationError);
          }
        }
      }
      const media = await client.query<{ note: string; media_type: "video" | "audio"; media_content_type: string; media_file_name: string; media_data_base64: string }>(
        "SELECT note, media_type, media_content_type, media_file_name, media_data_base64 FROM gifts WHERE id = $1",
        [id],
      );
      await client.query("COMMIT");
      const content = media.rows[0];
      const [replies, items] = await Promise.all([
        listGiftReplies(getDb(), id).catch(() => []),
        listGiftItems(getDb(), id).catch(() => []),
      ]);
      const response = NextResponse.json({
        ...summary({ ...gift, opened_at: gift.opened_at || new Date() }, true),
        stage: "open",
        senderImage: gift.sender_image && /^data:image\/(jpeg|png|webp);base64,/.test(gift.sender_image) ? gift.sender_image : null,
        note: content.note,
        mediaType: content.media_type,
        mediaName: content.media_file_name,
        mediaData: `data:${content.media_content_type};base64,${content.media_data_base64}`,
        items,
        replies,
        replyToken: createGiftReplyToken(id),
      });
      if (setCookie) response.headers.append("Set-Cookie", giftAccessCookie(id, isSecureRequest(request)));
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("[mesbo] Gift open failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The gift could not be opened. Please try again." }, { status: 500 });
  }
}
