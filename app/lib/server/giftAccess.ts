import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";

// Who may do what on a gift page, kept in httpOnly cookies for that one gift:
// - "location": opened the link in the "your gift is on its way" SMS, so they may
//   confirm or change the delivery location;
// - "open": typed the code we texted to the recipient's phone after they scanned
//   the QR on the parcel, so they may open the gift message.

export type GiftScope = "location" | "open";

const lifetimeMs: Record<GiftScope, number> = {
  location: 60 * 24 * 60 * 60 * 1000,
  open: 365 * 24 * 60 * 60 * 1000,
};

export const openCode = {
  digits: 6,
  lifetimeMinutes: 10,
  maxAttempts: 5,
  maxSendsPer15Minutes: 3,
  resendAfterSeconds: 45,
} as const;

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.OTP_HASH_SECRET;
  if (!value) throw new Error("AUTH_SECRET must be configured.");
  return value;
}

function sign(scope: GiftScope, giftId: string, expires: number): string {
  return createHmac("sha256", secret()).update(`gift-${scope}:${giftId.toLowerCase()}:${expires}`).digest("base64url");
}

function cookieName(scope: GiftScope, giftId: string): string {
  return `mesbo_gift_${scope}_${giftId.replace(/-/g, "").toLowerCase()}`;
}

export function giftAccessCookie(scope: GiftScope, giftId: string, secure: boolean): string {
  const expires = Date.now() + lifetimeMs[scope];
  return [
    `${cookieName(scope, giftId)}=${expires.toString(36)}.${sign(scope, giftId, expires)}`,
    "Path=/",
    `Max-Age=${Math.floor(lifetimeMs[scope] / 1000)}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function hasGiftAccess(request: Request, scope: GiftScope, giftId: string): boolean {
  const name = cookieName(scope, giftId);
  const value = (request.headers.get("cookie") || "").split(/;\s*/).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
  if (!value || value.length > 200) return false;
  const [expiresPart, signature] = value.split(".");
  const expires = parseInt(expiresPart || "", 36);
  if (!Number.isFinite(expires) || expires < Date.now() || !signature) return false;
  const expected = Buffer.from(sign(scope, giftId, expires));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isSecureRequest(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  return (forwarded ? forwarded.split(",")[0].trim() : new URL(request.url).protocol.replace(":", "")) === "https";
}

/** "+251912345678" → "+251 ••• ••• 678": enough for the recipient to recognise it. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6) return "•••";
  return `${phone.startsWith("+") ? "+" : ""}${digits.slice(0, 3)} ••• ••• ${digits.slice(-3)}`;
}

function hashCode(giftId: string, code: string): string {
  return createHmac("sha256", secret()).update(`gift-open-code:${giftId.toLowerCase()}:${code}`).digest("hex");
}

/**
 * Makes a new code for opening the gift, within the send limits. Runs inside the
 * caller's transaction; the caller texts the code after committing.
 */
export async function createGiftOpenCode(
  client: PoolClient,
  giftId: string,
): Promise<{ code: string } | { wait: number } | { limited: true }> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('gift-open-code'), hashtext($1))", [giftId]);
  const recent = await client.query<{ sends: string; seconds_since_last: number | null }>(
    `SELECT COUNT(*)::text AS sends, EXTRACT(EPOCH FROM now() - MAX(created_at))::float8 AS seconds_since_last
       FROM gift_open_codes WHERE gift_id = $1 AND created_at > now() - interval '15 minutes'`,
    [giftId],
  );
  const sends = Number(recent.rows[0]?.sends || 0);
  const since = recent.rows[0]?.seconds_since_last;
  if (sends >= openCode.maxSendsPer15Minutes) return { limited: true };
  if (since !== null && since !== undefined && since < openCode.resendAfterSeconds) {
    return { wait: Math.ceil(openCode.resendAfterSeconds - since) };
  }
  const code = String(randomInt(0, 10 ** openCode.digits)).padStart(openCode.digits, "0");
  await client.query(
    `INSERT INTO gift_open_codes (gift_id, code_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [giftId, hashCode(giftId, code), openCode.lifetimeMinutes],
  );
  return { code };
}

/** Forgets a code whose SMS could not be sent, so it doesn't count against the limits. */
export async function discardGiftOpenCode(client: PoolClient, giftId: string, code: string): Promise<void> {
  await client.query("DELETE FROM gift_open_codes WHERE gift_id = $1 AND code_hash = $2", [giftId, hashCode(giftId, code)]);
}

/** Checks a typed code against the latest one texted for this gift. Runs inside the caller's transaction. */
export async function checkGiftOpenCode(
  client: PoolClient,
  giftId: string,
  typed: string,
): Promise<"ok" | "wrong" | "expired" | "none" | "locked"> {
  const latest = await client.query<{ id: string; code_hash: string; expired: boolean; attempts: number; used: boolean }>(
    `SELECT id::text, code_hash, expires_at < now() AS expired, attempts, used_at IS NOT NULL AS used
       FROM gift_open_codes WHERE gift_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
    [giftId],
  );
  const row = latest.rows[0];
  if (!row || row.used) return "none";
  if (row.expired) return "expired";
  if (row.attempts >= openCode.maxAttempts) return "locked";
  const code = typed.replace(/\D/g, "");
  const expected = Buffer.from(row.code_hash);
  const actual = Buffer.from(hashCode(giftId, code));
  if (code.length === openCode.digits && expected.length === actual.length && timingSafeEqual(expected, actual)) {
    await client.query("UPDATE gift_open_codes SET used_at = now() WHERE id = $1", [row.id]);
    return "ok";
  }
  await client.query("UPDATE gift_open_codes SET attempts = attempts + 1 WHERE id = $1", [row.id]);
  return row.attempts + 1 >= openCode.maxAttempts ? "locked" : "wrong";
}
