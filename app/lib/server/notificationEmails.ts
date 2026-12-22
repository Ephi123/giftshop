import { createHmac, timingSafeEqual } from "node:crypto";
import { translator } from "../i18n";
import { notificationLink, notificationPlace } from "../notificationLinks";
import { ensureSchema, getDb } from "./db";
import { MailNotDelivered, mailConfigured, openMailer, type Mail } from "./mail";
import { sendNotificationTelegrams, telegramConfigured } from "./notificationTelegram";
import { runShopNews } from "./shopNews";

// Every notification for one person (a customer, a shop or service owner, a driver) is also
// emailed to them through Gmail (see mail.ts), unless they turned these emails off. Admins'
// news (addressed to the role) stays in Admin. A timer started in instrumentation.ts sends what
// is waiting every 20 seconds, so every place that adds a notification is covered.
//
// user_notifications.emailed_at is set once a notification is dealt with; email_result says how:
// sent, failed (that address refused it), skipped (no email, emails off, account closed),
// role (for admins), sale (the sale has its own email), old (waited more than two days).

const INTERVAL_MS = 20_000;
const MAX_AGE_DAYS = 2;

type Waiting = {
  id: string; recipient_user_id: string; order_id: string | null; event_type: string;
  message: string; message_am: string | null; created_at: Date;
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

const stopKey = (userId: string) =>
  createHmac("sha256", process.env.AUTH_SECRET || "").update(`notification-emails:${userId}`).digest("base64url");

/** Checks the key in a "stop these emails" link. */
export function checkNotificationStopKey(userId: string, key: string): boolean {
  if (!process.env.AUTH_SECRET) return false;
  const expected = Buffer.from(stopKey(userId));
  const given = Buffer.from(key);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The shop's public address, or null while it is still localhost (links wouldn't open). */
function siteOrigin(): string | null {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(configured)) return null;
  if (/^https?:\/\/(localhost|127\.|\[::1\])/i.test(configured)) return null;
  return configured;
}

/** A short subject: the first sentence, cut at a word. */
function subjectOf(message: string): string {
  const first = message.split(/(?<=[.!?።])\s/)[0] || message;
  return first.length <= 70 ? first : `${first.slice(0, 67).replace(/\s+\S*$/, "")}…`;
}

function notificationEmail(item: Waiting, to: string, roles: string[], origin: string): Mail {
  const english = item.message;
  // The Amharic the site shows: the stored Amharic, or the translation of the English.
  const translated = translator("am")(english);
  const amharic = item.message_am || (translated !== english ? translated : "");
  const link = `${origin}${notificationLink({ eventType: item.event_type, orderId: item.order_id }, notificationPlace({ eventType: item.event_type, orderId: item.order_id }, roles))}`;
  const stopLink = `${origin}/unsubscribe?kind=notifications&u=${item.recipient_user_id}&k=${stopKey(item.recipient_user_id)}`;
  const open = amharic ? "Open in Mesob · በመሶብ ይክፈቱ" : "Open in Mesob";
  const stop = "Stop these emails · እነዚህን ኢሜይሎች አቁም";
  return {
    to,
    subject: `Mesob · ${subjectOf(english)}`,
    text: [english, amharic, "", `${open}: ${link}`, "", `${stop}: ${stopLink}`].filter((line, index) => index !== 1 || line).join("\n"),
    html: `<!doctype html><html><body style="margin:0;background:#f4f2ec;font-family:Arial,'Noto Sans Ethiopic',sans-serif;color:#26302a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px"><tr><td style="padding:28px 28px 24px">
<p style="margin:0 0 18px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b7a66">Mesob · መሶብ</p>
<p style="margin:0 0 12px;font-size:17px;line-height:1.5">${escapeHtml(english)}</p>
${amharic ? `<p style="margin:0 0 12px;font-size:17px;line-height:1.6">${escapeHtml(amharic)}</p>` : ""}
<p style="margin:22px 0 0"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 24px;border-radius:8px;background:#26302a;color:#ffffff;font-size:15px;text-decoration:none">${escapeHtml(open)}</a></p>
<p style="margin:26px 0 0;font-size:12px;color:#7d8578"><a href="${escapeHtml(stopLink)}" style="color:#7d8578">${escapeHtml(stop)}</a></p>
</td></tr></table></td></tr></table></body></html>`,
    headers: {
      "List-Unsubscribe": `<${origin}/api/unsubscribe?kind=notifications&u=${item.recipient_user_id}&k=${stopKey(item.recipient_user_id)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

const globalForEmails = globalThis as typeof globalThis & { mesboSendingNotificationEmails?: boolean; mesboNotificationEmailTimer?: ReturnType<typeof setInterval> };

/** Emails what is waiting. Stops when the mail server fails (the rest waits for the next run). */
export async function sendNotificationEmails(): Promise<void> {
  const origin = siteOrigin();
  if (globalForEmails.mesboSendingNotificationEmails || !origin || !mailConfigured()) return;
  globalForEmails.mesboSendingNotificationEmails = true;
  let mailer: Awaited<ReturnType<typeof openMailer>> | null = null;
  try {
    await ensureSchema();
    const db = getDb();
    const done = (id: string, result: string) =>
      db.query("UPDATE user_notifications SET emailed_at = now(), email_result = $2 WHERE id = $1", [id, result]);
    // Admins' news stays in Admin; the sale is announced by its own email.
    await db.query(
      `UPDATE user_notifications SET emailed_at = now(),
              email_result = CASE WHEN recipient_user_id IS NULL THEN 'role' ELSE 'sale' END
        WHERE emailed_at IS NULL AND (recipient_user_id IS NULL OR event_type = 'holiday_sale')`,
    );
    for (;;) {
      // Claimed by setting email_result; one left "sending" by a run that was cut off is tried again after 10 minutes.
      const claimed = await db.query<Waiting>(
        `UPDATE user_notifications SET email_result = 'sending', emailed_at = NULL
          WHERE id = (SELECT id FROM user_notifications
                       WHERE emailed_at IS NULL AND recipient_user_id IS NOT NULL
                         AND (email_result IS NULL OR (email_result = 'sending' AND created_at < now() - interval '10 minutes'))
                       ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
          RETURNING id::text, recipient_user_id::text, order_id::text, event_type, message, message_am, created_at`,
      );
      const item = claimed.rows[0];
      if (!item) break;
      if (Date.now() - item.created_at.getTime() > MAX_AGE_DAYS * 86_400_000) {
        await done(item.id, "old");
        continue;
      }
      const person = await db.query<{ email: string | null; wanted: boolean; status: string; roles: string[] }>(
        `SELECT COALESCE(profiles.email, (SELECT identities.email FROM auth_identities identities
                          WHERE identities.user_id = users.id AND identities.email IS NOT NULL
                          ORDER BY identities.created_at LIMIT 1)) AS email,
                COALESCE(profiles.notification_emails, true) AS wanted, users.account_status AS status,
                COALESCE((SELECT array_agg(roles.role::text) FROM user_roles roles WHERE roles.user_id = users.id), '{}') AS roles
           FROM app_users users LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
          WHERE users.id = $1`,
        [item.recipient_user_id],
      );
      const recipient = person.rows[0];
      if (!recipient?.email || !recipient.wanted || recipient.status !== "active") {
        await done(item.id, "skipped");
        continue;
      }
      try {
        mailer ??= await openMailer();
        await mailer.send(notificationEmail(item, recipient.email, recipient.roles, origin));
        await done(item.id, "sent");
      } catch (error) {
        if (error instanceof MailNotDelivered) {
          await done(item.id, "failed");
          continue;
        }
        // The mail server itself failed (e.g. Gmail's daily limit): try this one again later.
        await db.query("UPDATE user_notifications SET email_result = NULL WHERE id = $1", [item.id]).catch(() => undefined);
        throw error;
      }
    }
  } catch (error) {
    console.error("[mesbo] Notification emails paused:", error instanceof Error ? error.message : error);
  } finally {
    mailer?.close();
    globalForEmails.mesboSendingNotificationEmails = false;
  }
}

/** Starts the timer once per server process (instrumentation.ts calls it). */
export function startNotificationEmails(): void {
  if (globalForEmails.mesboNotificationEmailTimer) return;
  if (!siteOrigin()) {
    console.warn("[mesbo] Notification emails are off: set NEXT_PUBLIC_SITE_URL to the shop's public address.");
  } else if (!mailConfigured()) {
    console.warn("[mesbo] Notification emails are off: set SMTP_USER and SMTP_PASSWORD (Gmail app password).");
  }
  if (!telegramConfigured()) {
    console.warn("[mesbo] Telegram notifications are off: set TELEGRAM_BOT_TOKEN and an https NEXT_PUBLIC_SITE_URL.");
  }
  // Emails and Telegram messages go out side by side; each keeps its own place in the queue.
  globalForEmails.mesboNotificationEmailTimer = setInterval(() => {
    void sendNotificationEmails();
    void sendNotificationTelegrams();
    // New products and sales for customers become notifications here, then go out like the rest.
    void runShopNews();
  }, INTERVAL_MS);
  globalForEmails.mesboNotificationEmailTimer.unref?.();
}
