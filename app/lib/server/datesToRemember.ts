import { ensureSchema, getDb } from "./db";
import { showDay } from "../ethiopianCalendar";
import { addisToday, dateLimit, dateTitleIn, daysBetween, type DateInput, nextOccurrence, occasionIcons, type Occasion, type SavedDate } from "../datesToRemember";

// The customer's dates to remember, and the reminder a few days before each (run with the
// customer news, see shopNews.ts). The reminder is a notification, so it also goes by email and
// Telegram, and opens the shop.

type Row = { id: string; person_name: string; occasion: Occasion; label: string; month: number; day: number; remind_days: number };
const present = (row: Row): SavedDate => ({
  id: row.id, personName: row.person_name, occasion: row.occasion, label: row.label, month: row.month, day: row.day, remindDays: row.remind_days,
});

export async function listDates(userId: string): Promise<SavedDate[]> {
  await ensureSchema();
  const result = await getDb().query<Row>(
    "SELECT id::text, person_name, occasion, label, month, day, remind_days FROM customer_dates WHERE user_id = $1",
    [userId],
  );
  const today = addisToday();
  // Soonest first.
  return result.rows.map(present).sort((a, b) => nextOccurrence(a.month, a.day, today).localeCompare(nextOccurrence(b.month, b.day, today)));
}

export async function addDate(userId: string, input: DateInput): Promise<SavedDate | { error: string }> {
  await ensureSchema();
  const count = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM customer_dates WHERE user_id = $1", [userId]);
  if ((count.rows[0]?.n ?? 0) >= dateLimit) return { error: `You can keep up to ${dateLimit} dates. Remove one to add another.` };
  const same = await getDb().query("SELECT 1 FROM customer_dates WHERE user_id = $1 AND lower(person_name) = lower($2) AND occasion = $3 AND month = $4 AND day = $5",
    [userId, input.personName, input.occasion, input.month, input.day]);
  if (same.rowCount) return { error: "That date is already in your list." };
  const result = await getDb().query<Row>(
    `INSERT INTO customer_dates (user_id, person_name, occasion, label, month, day, remind_days)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id::text, person_name, occasion, label, month, day, remind_days`,
    [userId, input.personName, input.occasion, input.label, input.month, input.day, input.remindDays],
  );
  return present(result.rows[0]);
}

export async function removeDate(userId: string, id: string): Promise<boolean> {
  await ensureSchema();
  const result = await getDb().query("DELETE FROM customer_dates WHERE id = $1 AND user_id = $2", [id, userId]);
  return Boolean(result.rowCount);
}

/** The reminder's words, in English and Amharic. */
export function reminderText(date: SavedDate, occurrence: string, days: number): { en: string; am: string } {
  const icon = occasionIcons[date.occasion];
  const when = days === 0 ? "is today" : days === 1 ? "is tomorrow" : `is in ${days} days`;
  const whenAm = days === 0 ? "ዛሬ ነው" : days === 1 ? "ነገ ነው" : `በ${days} ቀን ውስጥ ነው`;
  const day = showDay(occurrence, "en", "gregorian", { year: false });
  const dayAm = showDay(occurrence, "am", "ethiopian", { year: false });
  return {
    en: `${icon} ${dateTitleIn(date, "en")} ${when} (${day}). Find a gift for ${date.personName} and send it with a message from you.`,
    am: `${icon} ${dateTitleIn(date, "am")} ${whenAm} (${dayAm})። ለ${date.personName} ስጦታ ይምረጡና ከእርስዎ መልእክት ጋር ይላኩ።`,
  };
}

/** Queues the reminders that are due: each date once a year, its chosen number of days before. */
export async function remindDates(now = new Date()): Promise<number> {
  await ensureSchema();
  const db = getDb();
  const today = addisToday(now);
  const result = await db.query<Row & { user_id: string; reminded_for: string | null }>(
    `SELECT dates.id::text, dates.user_id::text, dates.person_name, dates.occasion, dates.label, dates.month, dates.day,
            dates.remind_days, to_char(dates.reminded_for, 'YYYY-MM-DD') AS reminded_for
       FROM customer_dates dates JOIN app_users users ON users.id = dates.user_id
      WHERE users.account_status = 'active'`,
  );
  let sent = 0;
  for (const row of result.rows) {
    const occurrence = nextOccurrence(row.month, row.day, today);
    const days = daysBetween(today, occurrence);
    if (days > row.remind_days || row.reminded_for === occurrence) continue;
    // Claim it first, so two runs can't remind twice.
    const claimed = await db.query("UPDATE customer_dates SET reminded_for = $2 WHERE id = $1 AND reminded_for IS DISTINCT FROM $2::date RETURNING id", [row.id, occurrence]);
    if (!claimed.rowCount) continue;
    const text = reminderText(present(row), occurrence, days);
    await db.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am) VALUES ($1, 'date_reminder', $2, $3)",
      [row.user_id, text.en, text.am],
    );
    sent += 1;
  }
  return sent;
}
