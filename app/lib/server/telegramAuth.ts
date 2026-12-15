import { createHmac, timingSafeEqual } from "node:crypto";
import { getDb } from "./db";
import { toE164Phone } from "../validation";

// Sign-up and sign-in inside the Telegram Mini App. Telegram gives the page signed data
// about the person (initData), and, when they tap "Share phone number", a signed contact.
// Both are checked with the bot token, so nobody can pretend to be someone else.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app

const MAX_AGE_SECONDS = 24 * 60 * 60;

/** The fields of a signed Telegram string, or null if the signature or age is wrong. */
function checkSigned(raw: string): URLSearchParams | null {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !raw || raw.length > 8192) return null;
  const fields = new URLSearchParams(raw);
  const hash = fields.get("hash") || "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const checkString = [...fields.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", secret).update(checkString).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;
  const signedAt = Number(fields.get("auth_date"));
  if (!Number.isFinite(signedAt) || Math.abs(Date.now() / 1000 - signedAt) > MAX_AGE_SECONDS) return null;
  return fields;
}

type TelegramUser = { id: number; first_name?: string; last_name?: string; username?: string };

function parse<T>(json: string | null): T | null {
  try {
    return json ? (JSON.parse(json) as T) : null;
  } catch {
    return null;
  }
}

/** The Telegram person in the Mini App's initData, if it is genuine. */
export function telegramUserFrom(initData: string): TelegramUser | null {
  const fields = checkSigned(initData);
  const user = parse<TelegramUser>(fields?.get("user") ?? null);
  return user && Number.isSafeInteger(user.id) && user.id > 0 ? user : null;
}

/** The person's own phone number from a signed "Share phone number" answer (E.164), if genuine. */
function telegramPhoneFrom(contactData: string, telegramId: number): string | null {
  const fields = checkSigned(contactData);
  const contact = parse<{ user_id?: number; phone_number?: string }>(fields?.get("contact") ?? null);
  // Only their own number: Telegram has already checked that one.
  if (!contact || contact.user_id !== telegramId || !contact.phone_number) return null;
  const digits = contact.phone_number.replace(/[^\d]/g, "");
  return toE164Phone(`+${digits}`) || null;
}

const nameOf = (user: TelegramUser) =>
  [user.first_name, user.last_name].filter(Boolean).join(" ").trim().slice(0, 70) || user.username || "Mesob customer";

/**
 * Signs in the Telegram person. With create, a new person gets a Mesob account with their
 * Telegram name and the phone number they shared (it must be shared); without it, only
 * someone who already has one is signed in. A shared number that already belongs to an account joins Telegram to it.
 */
export async function signInWithTelegram(initData: string, contactData: string, create: boolean) {
  const telegramUser = telegramUserFrom(initData);
  if (!telegramUser) return null;
  const subject = String(telegramUser.id);
  const phone = contactData ? telegramPhoneFrom(contactData, telegramUser.id) : null;

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    let userId: string | undefined;
    const known = await client.query<{ user_id: string }>(
      "SELECT user_id::text FROM auth_identities WHERE provider = 'telegram' AND provider_subject = $1",
      [subject],
    );
    userId = known.rows[0]?.user_id;

    if (!userId && phone) {
      // Their phone already has an account: Telegram becomes another way into it.
      const byPhone = await client.query<{ user_id: string }>(
        `SELECT profiles.user_id::text FROM customer_profiles profiles
          WHERE profiles.phone_e164 = $1 AND profiles.phone_verified_at IS NOT NULL
          ORDER BY profiles.created_at LIMIT 1`,
        [phone],
      );
      userId = byPhone.rows[0]?.user_id;
      if (userId) {
        await client.query(
          `INSERT INTO auth_identities (user_id, provider, provider_subject, phone_e164, phone_verified_at)
           VALUES ($1, 'telegram', $2, $3, now())`,
          [userId, subject, phone],
        );
      }
    }

    if (!userId) {
      if (!create || !phone) {
        await client.query("ROLLBACK");
        return null;
      }
      const created = await client.query<{ id: string }>(
        "INSERT INTO app_users (display_name) VALUES ($1) RETURNING id::text",
        [nameOf(telegramUser)],
      );
      userId = created.rows[0]?.id;
      if (!userId) throw new Error("Could not create the Telegram account.");
      await client.query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'customer')", [userId]);
      // Someone who typed this number but never proved it gives way to its real owner.
      await client.query(
        "UPDATE customer_profiles SET phone_e164 = NULL WHERE phone_e164 = $1 AND phone_verified_at IS NULL",
        [phone],
      );
      await client.query(
        `INSERT INTO customer_profiles (user_id, phone_e164, phone_verified_at)
         VALUES ($1, $2, CASE WHEN $2::text IS NULL THEN NULL ELSE now() END)`,
        [userId, phone],
      );
      await client.query(
        `INSERT INTO auth_identities (user_id, provider, provider_subject, phone_e164, phone_verified_at)
         VALUES ($1, 'telegram', $2, $3, CASE WHEN $3::text IS NULL THEN NULL ELSE now() END)`,
        [userId, subject, phone],
      );
    } else if (phone) {
      // Signed in before without a phone, now shared: verify it (unless another account has it).
      await client.query(
        `UPDATE customer_profiles SET phone_e164 = $2, phone_verified_at = now()
          WHERE user_id = $1 AND phone_verified_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM customer_profiles other WHERE other.phone_e164 = $2 AND other.user_id <> $1)`,
        [userId, phone],
      );
    }

    const account = await client.query<{ display_name: string; account_status: string }>(
      "SELECT display_name, account_status FROM app_users WHERE id = $1",
      [userId],
    );
    await client.query("COMMIT");
    const row = account.rows[0];
    if (!row || row.account_status !== "active") return null;
    return { id: userId, name: row.display_name };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
