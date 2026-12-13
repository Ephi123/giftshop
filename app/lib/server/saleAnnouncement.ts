import { createHmac, timingSafeEqual } from "node:crypto";
import { describeSale, todayInEthiopia, wishOf, type PublicSale, type SaleAnnouncement } from "../holidaySale";
import { translator, type Lang } from "../i18n";
import { saleMailLook } from "../saleTemplates";
import { getDb } from "./db";
import { describeForCustomers, loadHolidaySale } from "./holidaySale";
import { MailNotDelivered, mailConfigured, openMailer, type Mail } from "./mail";

// Telling customers about the holiday sale: a notification on the site, and an email to
// those who have an address and haven't stopped sale emails. Emails go out one by one
// from a queue, so an interrupted run can continue without writing to anyone twice.

const CUSTOMERS = `
  FROM app_users users
  JOIN user_roles roles ON roles.user_id = users.id AND roles.role = 'customer'
  LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
 WHERE users.account_status = 'active'`;
const WANTS_EMAIL = "profiles.email IS NOT NULL AND profiles.sale_emails";

/** Why emails can't be sent, or null. */
export function emailProblem(origin: string): string | null {
  if (!mailConfigured()) return "Email isn't set up yet. Add SMTP_USER and SMTP_PASSWORD to the shop's .env.local file and restart the shop. The README explains how.";
  if (/^(localhost|127\.|\[::1\])/.test(new URL(origin).host)) return "The links in the emails wouldn't open for customers, because the shop's address is still localhost. Set NEXT_PUBLIC_SITE_URL to the shop's public address first.";
  return null;
}

export async function loadAnnouncement(origin: string): Promise<SaleAnnouncement> {
  const db = getDb();
  const [sale, queue, audience] = await Promise.all([
    db.query<{ notified_at: Date | null; emailed_at: Date | null; email_error: string | null }>("SELECT notified_at, emailed_at, email_error FROM holiday_sale"),
    db.query<{ waiting: number; sent: number; failed: number }>(
      `SELECT count(*) FILTER (WHERE sent_at IS NULL AND failed_at IS NULL)::int AS waiting,
              count(sent_at)::int AS sent, count(failed_at)::int AS failed
         FROM sale_email_queue`,
    ),
    db.query<{ customers: number; emails: number }>(`SELECT count(*)::int AS customers, count(*) FILTER (WHERE ${WANTS_EMAIL})::int AS emails ${CUSTOMERS}`),
  ]);
  const row = sale.rows[0];
  return {
    notifiedAt: row?.notified_at?.toISOString() ?? null,
    emailedAt: row?.emailed_at?.toISOString() ?? null,
    error: row?.email_error ?? null,
    ...queue.rows[0],
    ...audience.rows[0],
    emailProblem: emailProblem(origin),
  };
}

const words = (sale: PublicSale, lang: Lang) => describeSale(sale, lang, translator(lang));

/** Sends the notifications and queues the emails, each once per sale. */
export async function announceSale(origin: string): Promise<{ error?: string }> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const told = (await client.query<{ notified_at: Date | null; emailed_at: Date | null }>("SELECT notified_at, emailed_at FROM holiday_sale FOR UPDATE")).rows[0];
    const sale = await loadHolidaySale(client);
    if (!told || !sale || !sale.enabled || sale.endsOn < todayInEthiopia()) {
      await client.query("ROLLBACK");
      return { error: "First save a sale that is turned on and hasn't ended." };
    }
    if (!told.notified_at) {
      // With both dates, because it may be read after the sale has started.
      const shown = { ...await describeForCustomers(sale, client), running: false };
      const message = (lang: Lang) => {
        const { title, dates } = words(shown, lang);
        const wish = wishOf(shown, lang);
        return `${wish && `${wish} `}${lang === "am" ? `${title}፣ ${dates}።` : `${title}, ${dates}.`}`;
      };
      // An unread one is about an earlier sale, or had the old percent or dates.
      await client.query("DELETE FROM user_notifications WHERE event_type = 'holiday_sale' AND read_at IS NULL");
      await client.query(
        `INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am)
         SELECT users.id, 'holiday_sale', $1, $2 ${CUSTOMERS}`,
        [message("en"), message("am")],
      );
      await client.query("UPDATE holiday_sale SET notified_at = now()");
    }
    if (!told.emailed_at && !emailProblem(origin)) {
      await client.query("DELETE FROM sale_email_queue");
      await client.query(`INSERT INTO sale_email_queue (user_id) SELECT users.id ${CUSTOMERS} AND ${WANTS_EMAIL}`);
      await client.query("UPDATE holiday_sale SET emailed_at = now(), email_error = NULL");
    }
    await client.query("COMMIT");
    return {};
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// ---------- "Stop sale emails" link ----------

const unsubscribeKey = (userId: string) =>
  createHmac("sha256", process.env.AUTH_SECRET || "").update(`sale-emails:${userId}`).digest("base64url");

export function checkUnsubscribeKey(userId: string, key: string): boolean {
  if (!process.env.AUTH_SECRET) return false;
  const expected = Buffer.from(unsubscribeKey(userId));
  const given = Buffer.from(key);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// ---------- The email, in Amharic and English ----------

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

function saleEmail(sale: PublicSale, userId: string, to: string, origin: string): Mail {
  const look = saleMailLook(sale);
  const link = `${origin}/?sale=1#shop`;
  const query = `u=${userId}&k=${unsubscribeKey(userId)}`;
  const stopLink = `${origin}/unsubscribe?${query}`;
  const sections = (["am", "en"] as const).map((lang) => {
    const t = translator(lang);
    return {
      lang,
      ...words(sale, lang),
      wish: wishOf(sale, lang),
      categories: sale.everything ? "" : sale.categories.map((name) => t(name)).join(" · "),
      shop: t("Shop the sale"),
      stop: t("Stop sale emails"),
    };
  });
  const both = (field: "shop" | "stop") => sections.map((section) => section[field]).join(" · ");
  const sectionHtml = sections.map((section) => `
<div lang="${section.lang}" style="margin:0 0 22px">
${section.wish && `<p style="margin:0 0 8px;font-family:Georgia,'Noto Serif Ethiopic',serif;font-size:27px;line-height:1.3;color:${look.wish}">${escapeHtml(section.wish)}</p>`}
<p style="margin:0 0 6px;font-size:18px;font-weight:bold;line-height:1.4">${escapeHtml(section.title)}</p>
<p style="margin:0 0 6px;font-size:15px">${escapeHtml(section.dates)}</p>
${section.categories && `<p style="margin:0;font-size:14px">${escapeHtml(section.categories)}</p>`}
</div>`).join("");
  // The woven border from plain cells: mail apps don't show drawn patterns.
  const stripe = (color: string) => `<tr><td height="4" bgcolor="${color}" style="height:4px;font-size:0;line-height:0">&nbsp;</td></tr>`;
  const motifs = look.signs.map(([sign, color]) => `<span style="color:${color}">${sign}&#65038;</span>`).join(" ");
  const border = `${look.stripes.map(stripe).join("")}<tr><td align="center" bgcolor="${look.ground}" style="background:${look.ground};padding:5px 0;font-size:15px;line-height:1.2;white-space:nowrap;overflow:hidden">${Array(Math.round(18 / look.signs.length)).fill(motifs).join(" ")}</td></tr>${[...look.stripes].reverse().map(stripe).join("")}`;
  return {
    to,
    subject: `🎉 ${sections.map((section) => section.title).join(" | ")}`,
    text: [
      ...sections.map((section) => [section.wish, section.title, section.dates, section.categories, `${section.shop}: ${link}`].filter(Boolean).join("\n")),
      `${both("stop")}: ${stopLink}`,
    ].join("\n\n"),
    html: `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f3f1ea;font-family:Arial,'Noto Sans Ethiopic',sans-serif;color:#2c3a31">
<table role="presentation" align="center" width="100%" style="max-width:520px;margin:0 auto;border-collapse:collapse;background:${look.cloth};color:${look.ink}">${border}<tr><td style="padding:28px 24px;text-align:center">
<p style="margin:0 0 18px;font-size:22px;font-weight:bold">Mesbo መስቦ</p>
<p style="display:inline-block;margin:0 0 18px;padding:10px 22px;border-radius:99px;background:${look.wish};color:${look.cloth};font-size:26px;font-weight:bold">−${sale.percent}%</p>
${sectionHtml}
<a href="${escapeHtml(link)}" style="display:inline-block;padding:13px 26px;border-radius:8px;background:${look.button};color:${look.buttonInk};font-size:16px;text-decoration:none">${escapeHtml(both("shop"))}</a>
<p style="margin:26px 0 0;font-size:12px"><a href="${escapeHtml(stopLink)}" style="color:${look.ink}">${escapeHtml(both("stop"))}</a></p>
</td></tr>${border}</table></body></html>`,
    headers: {
      "List-Unsubscribe": `<${origin}/api/unsubscribe?${query}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

// ---------- Sending ----------

const globalForSending = globalThis as typeof globalThis & { mesboSendingSaleEmails?: boolean };

/** Sends the waiting emails. Stops, keeping the rest waiting, when the mail server refuses or the sale is turned off. */
export async function sendSaleEmails(origin: string): Promise<void> {
  if (globalForSending.mesboSendingSaleEmails || emailProblem(origin)) return;
  globalForSending.mesboSendingSaleEmails = true;
  const db = getDb();
  let mailer: Awaited<ReturnType<typeof openMailer>> | null = null;
  try {
    for (;;) {
      const sale = await loadHolidaySale();
      if (!sale?.enabled || sale.endsOn < todayInEthiopia()) break;
      // One left claimed by a run that was cut off is tried again after 10 minutes.
      const claimed = await db.query<{ user_id: string }>(
        `UPDATE sale_email_queue SET claimed_at = now()
          WHERE user_id = (SELECT user_id FROM sale_email_queue
                            WHERE sent_at IS NULL AND failed_at IS NULL
                              AND (claimed_at IS NULL OR claimed_at < now() - interval '10 minutes')
                            LIMIT 1 FOR UPDATE SKIP LOCKED)
          RETURNING user_id::text`,
      );
      const userId = claimed.rows[0]?.user_id;
      if (!userId) break;
      const customer = await db.query<{ email: string }>(`SELECT profiles.email ${CUSTOMERS} AND ${WANTS_EMAIL} AND users.id = $1`, [userId]);
      if (!customer.rows[0]) {
        // Stopped sale emails, or closed the account, in the meantime.
        await db.query("DELETE FROM sale_email_queue WHERE user_id = $1", [userId]);
        continue;
      }
      try {
        if (!mailer) {
          mailer = await openMailer();
          await db.query("UPDATE holiday_sale SET email_error = NULL");
        }
        await mailer.send(saleEmail(await describeForCustomers(sale), userId, customer.rows[0].email, origin));
        await db.query("UPDATE sale_email_queue SET sent_at = now() WHERE user_id = $1", [userId]);
      } catch (error) {
        if (!(error instanceof MailNotDelivered)) {
          await db.query("UPDATE sale_email_queue SET claimed_at = NULL WHERE user_id = $1", [userId]);
          throw error;
        }
        await db.query("UPDATE sale_email_queue SET failed_at = now() WHERE user_id = $1", [userId]);
      }
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown error";
    console.error("[mesbo] Sending sale emails stopped:", reason);
    await db.query("UPDATE holiday_sale SET email_error = $1", [reason.slice(0, 300)]).catch(() => undefined);
  } finally {
    mailer?.close();
    globalForSending.mesboSendingSaleEmails = false;
  }
}
