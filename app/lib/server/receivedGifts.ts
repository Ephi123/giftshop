import { auth } from "../../../auth";
import { normalizePhone } from "./accounts";
import { getDb } from "./db";
import { giftOrderStatusSql } from "./services";

// "Sent to you" on Gift messages: every gift sent to the signed-in person's verified phone number,
// from everyone. A message plays here only after the recipient opened that gift once with its QR
// (and the code texted to them), and once its opening time has come, so nothing is spoiled early.
// Each QR still opens only its own gift.

/** The signed-in person's verified phone (E.164), or null. */
export async function recipientPhone(): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.id || !session.user.phoneVerified || !session.user.phone) return null;
  try { return normalizePhone(session.user.phone); } catch { return null; }
}

export type ReceivedGift = {
  id: string;
  sender: string;
  senderImage: string | null;
  sentAt: string;
  /** on-the-way: not delivered yet; to-open: delivered, open it with its QR first; waiting: opens later; open: plays here. */
  stage: "on-the-way" | "to-open" | "waiting" | "open";
  unlockAt: string;
  note: string;
  mediaType: "video" | "audio" | null;
  song: { id: string; title: string; artist: string; audioVersion: number } | null;
};

export async function listReceivedGifts(phone: string): Promise<ReceivedGift[]> {
  const result = await getDb().query<{
    id: string; sender: string; sender_image: string | null; placed_at: Date; status: string; opened_at: Date | null; unlock_at: Date;
    note: string; media_type: "video" | "audio" | null; song_id: string | null; song_title: string | null; song_artist: string | null; song_version: Date | null;
  }>(
    `SELECT gifts.id::text, senders.display_name AS sender, senders.profile_image AS sender_image, orders.placed_at,
            ${giftOrderStatusSql} AS status, gifts.opened_at, gifts.unlock_at, gifts.note, gifts.media_type,
            songs.id::text AS song_id, songs.title AS song_title, songs.artist AS song_artist, songs.audio_updated_at AS song_version
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
       JOIN app_users senders ON senders.id = orders.customer_id
       LEFT JOIN music_cards songs ON songs.id = gifts.music_card_id
      WHERE deliveries.phone = $1 AND orders.payment_status IN ('paid', 'unpaid')
      ORDER BY orders.placed_at DESC
      LIMIT 200`,
    [phone],
  );
  return result.rows.map((row) => {
    const stage: ReceivedGift["stage"] = row.status !== "delivered" ? "on-the-way"
      : !row.opened_at ? "to-open"
      : Date.now() < row.unlock_at.getTime() ? "waiting" : "open";
    const open = stage === "open";
    return {
      id: row.id,
      sender: row.sender.trim().split(/\s+/)[0] || "Someone",
      senderImage: row.sender_image && /^https?:\/\//.test(row.sender_image) ? row.sender_image : null,
      sentAt: row.placed_at.toISOString(),
      stage,
      unlockAt: row.unlock_at.toISOString(),
      note: open ? row.note : "",
      mediaType: open ? row.media_type : null,
      song: open && row.song_id && row.song_title ? { id: row.song_id, title: row.song_title, artist: row.song_artist || "", audioVersion: new Date(row.song_version ?? 0).getTime() } : null,
    };
  });
}

/** The recording of a gift sent to this phone, if it may play here. */
export async function receivedGiftMedia(phone: string, giftId: string) {
  const result = await getDb().query<{ media_data_base64: string | null; media_storage_key: string | null; media_content_type: string | null; media_type: "video" | "audio" | null }>(
    `SELECT gifts.media_data_base64, gifts.media_storage_key, gifts.media_content_type, gifts.media_type
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
      WHERE gifts.id = $1 AND deliveries.phone = $2 AND orders.payment_status IN ('paid', 'unpaid')
        AND gifts.opened_at IS NOT NULL AND gifts.unlock_at <= now() AND ${giftOrderStatusSql} = 'delivered'`,
    [giftId, phone],
  );
  return result.rows[0] ?? null;
}
