import { translator } from "../i18n";
import { notificationLink, notificationPlace } from "../notificationLinks";
import { ensureSchema, getDb } from "./db";

// Every notification for someone whose account is linked to Telegram (they signed up or in
// with "Continue with Telegram") is also sent to them by the Mesob bot, with a button that
// opens what it's about inside Telegram. They can stop it with /stop in the bot or in their
// profile. Runs on the same 20-second timer as the emails (instrumentation.ts).
//
// user_notifications.telegram_at is set once a notification is dealt with; telegram_result:
// sent, blocked (they blocked the bot or never opened it), failed, skipped (not linked, turned
// off, account closed), role (admins' news), old (waited more than two days).

const MAX_AGE_DAYS = 2;

type Waiting = {
  id: string; recipient_user_id: string; order_id: string | null; event_type: string;
  message: string; message_am: string | null; created_at: Date;
};

const escapeHtml = (text: string) => text.replace(/[&<>]/g, (letter) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[letter]!);

function siteOrigin(): string | null {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//i.test(configured) || /^https:\/\/(localhost|127\.|\[::1\])/i.test(configured)) return null;
  return configured;
}

export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && siteOrigin());
}

class TelegramBusy extends Error {}

async function sendMessage(chatId: string, text: string, buttonText: string, url: string): Promise<"sent" | "blocked" | "failed"> {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [[{ text: buttonText, web_app: { url } }]] },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.ok) return "sent";
  // Too many messages, or Telegram is having trouble: try again on the next run.
  if (response.status === 429 || response.status >= 500) throw new TelegramBusy(`Telegram answered ${response.status}.`);
  return response.status === 403 ? "blocked" : "failed";
}

const globalForTelegram = globalThis as typeof globalThis & { mesboSendingTelegram?: boolean };

/** Sends what is waiting. Stops when Telegram is busy (the rest waits for the next run). */
export async function sendNotificationTelegrams(): Promise<void> {
  const origin = siteOrigin();
  if (globalForTelegram.mesboSendingTelegram || !origin || !process.env.TELEGRAM_BOT_TOKEN) return;
  globalForTelegram.mesboSendingTelegram = true;
  try {
    await ensureSchema();
    const db = getDb();
    const done = (id: string, result: string) =>
      db.query("UPDATE user_notifications SET telegram_at = now(), telegram_result = $2 WHERE id = $1", [id, result]);
    await db.query(
      `UPDATE user_notifications SET telegram_at = now(), telegram_result = 'role'
        WHERE telegram_at IS NULL AND recipient_user_id IS NULL`,
    );
    for (;;) {
      const claimed = await db.query<Waiting>(
        `UPDATE user_notifications SET telegram_result = 'sending'
          WHERE id = (SELECT id FROM user_notifications
                       WHERE telegram_at IS NULL AND recipient_user_id IS NOT NULL
                         AND (telegram_result IS NULL OR (telegram_result = 'sending' AND created_at < now() - interval '10 minutes'))
                       ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
          RETURNING id::text, recipient_user_id::text, order_id::text, event_type, message, message_am, created_at`,
      );
      const item = claimed.rows[0];
      if (!item) break;
      if (Date.now() - item.created_at.getTime() > MAX_AGE_DAYS * 86_400_000) {
        await done(item.id, "old");
        continue;
      }
      const person = await db.query<{ chat: string | null; wanted: boolean; status: string; roles: string[] }>(
        `SELECT (SELECT identities.provider_subject FROM auth_identities identities
                  WHERE identities.user_id = users.id AND identities.provider = 'telegram'
                  ORDER BY identities.created_at LIMIT 1) AS chat,
                COALESCE(profiles.telegram_notifications, true) AS wanted, users.account_status AS status,
                COALESCE((SELECT array_agg(roles.role::text) FROM user_roles roles WHERE roles.user_id = users.id), '{}') AS roles
           FROM app_users users LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
          WHERE users.id = $1`,
        [item.recipient_user_id],
      );
      const recipient = person.rows[0];
      if (!recipient?.chat || !recipient.wanted || recipient.status !== "active") {
        await done(item.id, "skipped");
        continue;
      }
      const target = { eventType: item.event_type, orderId: item.order_id };
      const link = `${origin}${notificationLink(target, notificationPlace(target, recipient.roles))}`;
      const translated = translator("am")(item.message);
      const amharic = item.message_am || (translated !== item.message ? translated : "");
      const text = [`🎁 <b>Mesob · መሶብ</b>`, "", escapeHtml(item.message), ...(amharic ? ["", escapeHtml(amharic)] : [])].join("\n");
      try {
        await done(item.id, await sendMessage(recipient.chat, text, "Open in Mesob · በመሶብ ይክፈቱ", link));
      } catch (error) {
        await db.query("UPDATE user_notifications SET telegram_result = NULL WHERE id = $1", [item.id]).catch(() => undefined);
        throw error;
      }
    }
  } catch (error) {
    console.error("[mesbo] Telegram notifications paused:", error instanceof Error ? error.message : error);
  } finally {
    globalForTelegram.mesboSendingTelegram = false;
  }
}

/** /stop and /notify in the bot: turns these messages off or on for the linked account. */
export async function setTelegramNotifications(telegramId: string, on: boolean): Promise<boolean> {
  await ensureSchema();
  const result = await getDb().query(
    `INSERT INTO customer_profiles (user_id, telegram_notifications)
     SELECT identities.user_id, $2 FROM auth_identities identities
      WHERE identities.provider = 'telegram' AND identities.provider_subject = $1
     ON CONFLICT (user_id) DO UPDATE SET telegram_notifications = EXCLUDED.telegram_notifications`,
    [telegramId, on],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * A message straight to whoever has a Mesob account with this phone number and Telegram linked
 * (and hasn't turned Telegram messages off): used for gift recipients, who may not be customers.
 * path: where its button opens, on this site. False when there's no such person or it failed.
 */
export async function sendTelegramToPhone(phone: string, message: string, buttonText: string, path: string): Promise<boolean> {
  const origin = siteOrigin();
  if (!origin || !process.env.TELEGRAM_BOT_TOKEN || !phone) return false;
  const found = await getDb().query<{ chat: string }>(
    `SELECT identities.provider_subject AS chat
       FROM customer_profiles profiles
       JOIN app_users users ON users.id = profiles.user_id AND users.account_status = 'active'
       JOIN auth_identities identities ON identities.user_id = profiles.user_id AND identities.provider = 'telegram'
      WHERE profiles.phone_e164 = $1 AND COALESCE(profiles.telegram_notifications, true)
      ORDER BY identities.created_at LIMIT 1`,
    [phone],
  );
  const chat = found.rows[0]?.chat;
  if (!chat) return false;
  try {
    return (await sendMessage(chat, [`🎁 <b>Mesob · መሶብ</b>`, "", escapeHtml(message)].join("\n"), buttonText, `${origin}${path}`)) === "sent";
  } catch (error) {
    console.error("[mesbo] Telegram to the recipient failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
