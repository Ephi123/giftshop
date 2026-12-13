import { createHmac, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";

// A reply token proves the holder just unlocked a gift message (by phone code or
// by phone + gift password). It lets the recipient send a thank-you and replay it
// without entering the password again. Tokens are tied to one gift and expire.

const tokenLifetimeMs = 3 * 60 * 60 * 1000;

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.OTP_HASH_SECRET;
  if (!value) throw new Error("AUTH_SECRET must be configured.");
  return value;
}

function sign(giftId: string, expires: number): string {
  return createHmac("sha256", secret()).update(`gift-reply:${giftId.toLowerCase()}:${expires}`).digest("base64url");
}

export function createGiftReplyToken(giftId: string): string {
  const expires = Date.now() + tokenLifetimeMs;
  return `${expires.toString(36)}.${sign(giftId, expires)}`;
}

export function verifyGiftReplyToken(giftId: string, token: unknown): boolean {
  if (typeof token !== "string" || token.length > 200) return false;
  const [expiresPart, signature] = token.split(".");
  const expires = parseInt(expiresPart || "", 36);
  if (!Number.isFinite(expires) || expires < Date.now() || !signature) return false;
  const expected = Buffer.from(sign(giftId, expires));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export type GiftReplySummary = {
  id: string;
  mediaType: "video" | "audio" | null;
  note: string;
  createdAt: string;
  seen: boolean;
};

export async function listGiftReplies(db: Pool | PoolClient, giftId: string): Promise<GiftReplySummary[]> {
  const result = await db.query<{ id: string; media_type: "video" | "audio" | null; note: string; created_at: Date; seen_at: Date | null }>(
    `SELECT id::text, media_type, note, created_at, seen_at
       FROM gift_replies WHERE gift_id = $1 ORDER BY created_at`,
    [giftId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    mediaType: row.media_type,
    note: row.note,
    createdAt: new Date(row.created_at).toISOString(),
    seen: Boolean(row.seen_at),
  }));
}

/**
 * Serves stored media with HTTP Range support. iPhone Safari will not play a
 * video unless the server answers byte-range requests with 206 Partial Content.
 */
export function mediaResponse(request: Request, media: Buffer, contentType: string): Response {
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Content-Disposition": "inline",
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
  };
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    const size = media.length;
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    const part = media.subarray(start, end + 1);
    return new Response(new Uint8Array(part), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(part.length) },
    });
  }
  return new Response(new Uint8Array(media), { headers: { ...headers, "Content-Length": String(media.length) } });
}
