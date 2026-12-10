import { createHmac, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { normalizeGiftCode } from "../giftCode";

// Proof that this browser has the gift code (from the recipient's SMS link, or
// typed on the gift page). It is kept in an httpOnly cookie for one gift, so the
// recipient confirms the location and later opens the gift without signing up.

const lifetimeMs = 90 * 24 * 60 * 60 * 1000;
export const maxCodeFailuresPerHour = 10;

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.OTP_HASH_SECRET;
  if (!value) throw new Error("AUTH_SECRET must be configured.");
  return value;
}

function sign(giftId: string, expires: number): string {
  return createHmac("sha256", secret()).update(`gift-access:${giftId.toLowerCase()}:${expires}`).digest("base64url");
}

export function giftAccessCookieName(giftId: string): string {
  return `mesbo_gift_${giftId.replace(/-/g, "").toLowerCase()}`;
}

export function giftAccessCookie(giftId: string, secure: boolean): string {
  const expires = Date.now() + lifetimeMs;
  const value = `${expires.toString(36)}.${sign(giftId, expires)}`;
  return [
    `${giftAccessCookieName(giftId)}=${value}`,
    "Path=/",
    `Max-Age=${Math.floor(lifetimeMs / 1000)}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function hasGiftAccess(request: Request, giftId: string): boolean {
  const name = giftAccessCookieName(giftId);
  const cookie = request.headers.get("cookie") || "";
  const value = cookie.split(/;\s*/).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
  if (!value || value.length > 200) return false;
  const [expiresPart, signature] = value.split(".");
  const expires = parseInt(expiresPart || "", 36);
  if (!Number.isFinite(expires) || expires < Date.now() || !signature) return false;
  const expected = Buffer.from(sign(giftId, expires));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isSecureRequest(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  return (forwarded ? forwarded.split(",")[0].trim() : new URL(request.url).protocol.replace(":", "")) === "https";
}

/**
 * Checks a typed gift code against the gift, with a per-gift limit on wrong
 * guesses. Runs inside the caller's transaction.
 */
export async function checkGiftCode(
  client: PoolClient,
  giftId: string,
  storedCode: string | null,
  typed: string,
): Promise<"ok" | "wrong" | "locked"> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('gift-code'), hashtext($1))", [giftId]);
  const failures = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM gift_access_attempts
      WHERE gift_id = $1 AND NOT succeeded AND attempted_at > now() - interval '1 hour'`,
    [giftId],
  );
  if (Number(failures.rows[0]?.count || 0) >= maxCodeFailuresPerHour) return "locked";
  const code = normalizeGiftCode(typed);
  const ok = Boolean(code && storedCode && code === storedCode);
  await client.query("INSERT INTO gift_access_attempts (gift_id, succeeded) VALUES ($1, $2)", [giftId, ok]);
  return ok ? "ok" : "wrong";
}
