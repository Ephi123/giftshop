import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { checkGiftOpenCode, giftAccessCookie, hasGiftAccess, isSecureRequest, maskPhone } from "../../../lib/server/giftAccess";
import { createGiftReplyToken, listGiftReplies } from "../../../lib/server/giftReplies";
import { giftOrderStatusSql } from "../../../lib/server/services";
import { listGiftItems } from "../../../lib/server/giftItems";
import { isPublicFileUrl, privateFileUrl } from "../../../lib/server/storage";

// The recipient's gift page.
// - Before delivery: the page says the gift is on its way. Someone who came from the
//   SMS link may confirm or change the location (see ./location).
// - After delivery: scanning the QR on the parcel opens this page, which texts a code
//   to the recipient's phone (./open-code). Typing that code opens the gift.
// - Once it has been opened, the QR is the key: scanning it plays the message on any
//   phone, every time, without a code (the card is the recipient's keepsake).

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GiftRow = {
  id: string;
  recipient_name: string;
  recipient_phone: string;
  unlock_at: Date;
  opened_at: Date | null;
  /** "delivered" once the gift is in the recipient's hands (with a service: when that is done). */
  order_status: string;
  for_service: boolean;
  order_number: string;
  customer_id: string;
  sender_name: string;
  sender_image: string | null;
};

type Stage = "on-the-way" | "delivered" | "waiting" | "open";

/** The code is needed only until the gift has been opened once. */
function mayOpen(request: Request, gift: GiftRow): boolean {
  return hasGiftAccess(request, "open", gift.id) || (gift.order_status === "delivered" && Boolean(gift.opened_at));
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "";
}

async function loadGift(id: string): Promise<GiftRow | undefined> {
  await ensureSchema();
  const result = await getDb().query<GiftRow>(
    `SELECT gifts.id::text, gifts.recipient_name, deliveries.phone AS recipient_phone,
            gifts.unlock_at, gifts.opened_at,
            ${giftOrderStatusSql} AS order_status, EXISTS (SELECT 1 FROM service_bookings WHERE order_id = orders.id) AS for_service, orders.order_number, orders.customer_id::text AS customer_id,
            senders.display_name AS sender_name, senders.profile_image AS sender_image
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
       JOIN app_users senders ON senders.id = orders.customer_id
      WHERE gifts.id = $1 AND orders.payment_status IN ('paid', 'unpaid')`,
    [id],
  );
  return result.rows[0];
}

function stageOf(gift: GiftRow, canOpen: boolean): Stage {
  if (gift.order_status !== "delivered") return "on-the-way";
  if (!canOpen) return "delivered";
  return Date.now() < new Date(gift.unlock_at).getTime() ? "waiting" : "open";
}

function summary(request: Request, gift: GiftRow, canOpen: boolean) {
  const stage = stageOf(gift, canOpen);
  return {
    id: gift.id,
    stage,
    canOpen,
    canConfirmLocation: !gift.for_service && (canOpen || hasGiftAccess(request, "location", gift.id)),
    forService: gift.for_service,
    recipient: firstName(gift.recipient_name),
    senderName: firstName(gift.sender_name),
    unlockAt: new Date(gift.unlock_at).toISOString(),
    opened: Boolean(gift.opened_at),
    // Where the opening code goes, shown only once the parcel has been delivered.
    ...(stage === "delivered" ? { phoneHint: maskPhone(gift.recipient_phone) } : {}),
  };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
  try {
    const gift = await loadGift(id);
    if (!gift) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
    return NextResponse.json(summary(request, gift, mayOpen(request, gift)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Gift load failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The gift could not be loaded." }, { status: 500 });
  }
}

/**
 * Body: { code?: string }, the code texted to the recipient. A correct code is
 * remembered (cookie), and once the gift's opening time has come the answer
 * carries the gift.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
  let typed = "";
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && "code" in body && typeof body.code === "string") typed = body.code.slice(0, 20);
  } catch {
    // An empty body means "open with the code I already gave".
  }

  try {
    const gift = await loadGift(id);
    if (!gift) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
    if (gift.order_status !== "delivered") {
      return NextResponse.json({ error: "Your gift isn't delivered yet. You can open it once it arrives." }, { status: 409 });
    }

    let canOpen = mayOpen(request, gift);
    let setCookie = false;
    const client = await getDb().connect();
    try {
      await client.query("BEGIN");
      if (!canOpen) {
        if (!typed.trim()) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "Enter the 6-digit code we texted you." }, { status: 400 });
        }
        const check = await checkGiftOpenCode(client, id, typed);
        await client.query("COMMIT");
        if (check === "none") return NextResponse.json({ error: "Tap \"Text me the code\" to get a code first." }, { status: 400 });
        if (check === "expired") return NextResponse.json({ error: "That code has expired. Tap \"Text me a new code\"." }, { status: 400 });
        if (check === "locked") return NextResponse.json({ error: "Too many wrong tries. Tap \"Text me a new code\"." }, { status: 429 });
        if (check === "wrong") return NextResponse.json({ error: "That code doesn't match. Check the SMS and try again." }, { status: 403 });
        canOpen = true;
        setCookie = true;
        await client.query("BEGIN");
      }

      const withCookie = (response: NextResponse) => {
        if (setCookie) response.headers.append("Set-Cookie", giftAccessCookie("open", id, isSecureRequest(request)));
        response.headers.set("Cache-Control", "no-store");
        return response;
      };

      if (stageOf(gift, canOpen) !== "open") {
        await client.query("ROLLBACK");
        return withCookie(NextResponse.json(summary(request, gift, canOpen)));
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
      const media = await client.query<{
        note: string; media_type: "video" | "audio" | null; media_content_type: string | null;
        media_file_name: string | null; media_data_base64: string | null; media_storage_key: string | null;
        song_id: string | null; song_title: string | null; song_artist: string | null; song_lyrics: string | null;
        song_version: Date | null; song_category: string | null; song_category_am: string | null; song_artist_photo: string | null;
      }>(
        `SELECT gifts.note, gifts.media_type, gifts.media_content_type, gifts.media_file_name, gifts.media_data_base64, gifts.media_storage_key,
                songs.id::text AS song_id, songs.title AS song_title, songs.artist AS song_artist,
                songs.lyrics AS song_lyrics, songs.audio_updated_at AS song_version,
                songs.artist_photo AS song_artist_photo, music_categories.name AS song_category, music_categories.name_am AS song_category_am
           FROM gifts
           LEFT JOIN music_cards songs ON songs.id = gifts.music_card_id
           LEFT JOIN music_categories ON music_categories.id = songs.category_id
          WHERE gifts.id = $1`,
        [id],
      );
      await client.query("COMMIT");
      const content = media.rows[0];
      const [replies, items, fromSender] = await Promise.all([
        listGiftReplies(getDb(), id).catch(() => []),
        listGiftItems(getDb(), id).catch(() => []),
        // Every message the same sender sent this same person, already opened: one tap to play each.
        getDb().query<{ id: string; placed_at: Date; media_type: "video" | "audio" | null; has_song: boolean; note: string }>(
          `SELECT others.id::text, orders.placed_at, others.media_type, others.music_card_id IS NOT NULL AS has_song, others.note
             FROM gifts others
             JOIN orders ON orders.id = others.order_id
             JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
            WHERE orders.customer_id = $1 AND deliveries.phone = $2 AND orders.payment_status IN ('paid', 'unpaid')
              AND (others.id = $3 OR (others.opened_at IS NOT NULL AND others.unlock_at <= now() AND ${giftOrderStatusSql} = 'delivered'))
            ORDER BY orders.placed_at DESC LIMIT 50`,
          [gift.customer_id, gift.recipient_phone, id],
        ).then((result) => result.rows.map((row) => ({
          id: row.id, sentAt: row.placed_at.toISOString(), mediaType: row.media_type, hasSong: row.has_song,
          note: row.note.length > 60 ? `${row.note.slice(0, 57)}…` : row.note,
        }))).catch(() => []),
      ]);
      return withCookie(NextResponse.json({
        ...summary(request, { ...gift, opened_at: gift.opened_at || new Date() }, true),
        senderImage: gift.sender_image && (/^data:image\/(jpeg|png|webp);base64,/.test(gift.sender_image) || isPublicFileUrl(gift.sender_image)) ? gift.sender_image : null,
        note: content.note,
        mediaType: content.media_type,
        mediaName: content.media_file_name || "",
        // In Postgres: the file itself. In Cloudflare R2: a link that works for an hour.
        mediaData: !content.media_type ? ""
          : content.media_data_base64 ? `data:${content.media_content_type};base64,${content.media_data_base64}`
          : content.media_storage_key && !content.media_storage_key.startsWith("postgres:")
            ? await privateFileUrl(content.media_storage_key, { seconds: 60 * 60, contentType: content.media_content_type || undefined })
            : "",
        song: content.song_id ? {
          id: content.song_id,
          title: content.song_title || "",
          artist: content.song_artist || "",
          lyrics: content.song_lyrics || "",
          category: content.song_category || "",
          categoryAm: content.song_category_am || "",
          artistPhoto: content.song_artist_photo || "",
          audioVersion: content.song_version ? new Date(content.song_version).getTime() : 0,
        } : null,
        items,
        replies,
        fromSender,
        replyToken: createGiftReplyToken(id),
      }));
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
