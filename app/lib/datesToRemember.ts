// Dates to remember: a customer's birthdays, anniversaries and holidays of the people they love,
// with a reminder a few days before (see server/datesToRemember.ts). The date repeats every year.

export const occasions = ["birthday", "anniversary", "holiday", "graduation", "other"] as const;
export type Occasion = (typeof occasions)[number];
export const occasionNames: Record<Occasion, string> = {
  birthday: "Birthday", anniversary: "Anniversary", holiday: "Holiday", graduation: "Graduation", other: "Something else",
};
export const occasionIcons: Record<Occasion, string> = { birthday: "🎂", anniversary: "💍", holiday: "🎉", graduation: "🎓", other: "💝" };
export const remindChoices = [1, 3, 7, 14] as const;
export const dateLimit = 40;

export type SavedDate = {
  id: string;
  personName: string;
  occasion: Occasion;
  label: string;
  month: number;
  day: number;
  remindDays: number;
};

export type DateInput = Omit<SavedDate, "id">;

/** Holidays a customer can add in one tap (fixed Gregorian dates). */
export const holidayPresets: { label: string; month: number; day: number; icon: string }[] = [
  { label: "Genna (Christmas)", month: 1, day: 7, icon: "🎄" },
  { label: "Timket", month: 1, day: 19, icon: "💧" },
  { label: "Valentine's Day", month: 2, day: 14, icon: "❤️" },
  { label: "Enkutatash (New Year)", month: 9, day: 11, icon: "🌼" },
  { label: "Meskel", month: 9, day: 27, icon: "🔥" },
];

const pad = (value: number) => String(value).padStart(2, "0");
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Today in Addis Ababa, as YYYY-MM-DD. */
export function addisToday(now = new Date()): string {
  return new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** The next time the date comes (today counts), as YYYY-MM-DD. 29 February: the 28th in other years. */
export function nextOccurrence(month: number, day: number, today: string): string {
  const year = Number(today.slice(0, 4));
  for (const candidate of [year, year + 1]) {
    const date = `${candidate}-${pad(month)}-${pad(Math.min(day, daysIn(candidate, month)))}`;
    if (date >= today) return date;
  }
  return `${year + 1}-${pad(month)}-${pad(day)}`;
}

/** Whole days from today to a YYYY-MM-DD date. */
export function daysBetween(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** "Hanna's birthday", "Meskel with Hanna", or the customer's own words. */
export function dateTitle(date: Pick<SavedDate, "personName" | "occasion" | "label">): string {
  if (date.label.trim()) return date.occasion === "holiday" ? `${date.label.trim()} · ${date.personName}` : date.label.trim();
  const owner = date.personName.trim().endsWith("s") ? `${date.personName.trim()}’` : `${date.personName.trim()}’s`;
  return date.occasion === "other" ? `A day for ${date.personName.trim()}` : `${owner} ${occasionNames[date.occasion].toLowerCase()}`;
}

export const occasionNamesAm: Record<Occasion, string> = { birthday: "የልደት ቀን", anniversary: "ዓመታዊ በዓል", holiday: "በዓል", graduation: "ምረቃ", other: "ልዩ ቀን" };

/** The title in the reader's language: "Hanna's birthday" / "የHanna የልደት ቀን"; a named day keeps its name. */
export function dateTitleIn(date: Pick<SavedDate, "personName" | "occasion" | "label">, lang: "en" | "am"): string {
  if (date.label.trim()) {
    if (date.occasion !== "holiday") return `${date.label.trim()} · ${date.personName.trim()}`;
    return lang === "am" ? `${date.label.trim()} ከ${date.personName.trim()} ጋር` : `${date.label.trim()} with ${date.personName.trim()}`;
  }
  if (lang === "am") return date.occasion === "other" ? `ለ${date.personName.trim()} ልዩ ቀን` : `የ${date.personName.trim()} ${occasionNamesAm[date.occasion]}`;
  return dateTitle(date);
}

/** Checks what the customer sends; returns the cleaned date or what's wrong. */
export function checkDateInput(input: unknown): DateInput | { error: string } {
  if (typeof input !== "object" || input === null) return { error: "The date isn't valid." };
  const raw = input as Record<string, unknown>;
  const personName = typeof raw.personName === "string" ? raw.personName.trim().replace(/\s+/g, " ") : "";
  const label = typeof raw.label === "string" ? raw.label.trim().replace(/\s+/g, " ") : "";
  const month = Number(raw.month);
  const day = Number(raw.day);
  const remindDays = Number(raw.remindDays ?? 7);
  if (!personName) return { error: "Who is it for? Add their name." };
  if (personName.length > 60) return { error: "Keep the name under 60 characters." };
  if (label.length > 60) return { error: "Keep the description under 60 characters." };
  if (!occasions.includes(raw.occasion as Occasion)) return { error: "Choose what the day is." };
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > daysIn(2024, month)) {
    return { error: "Choose the date." };
  }
  if (!(remindChoices as readonly number[]).includes(remindDays)) return { error: "Choose when to be reminded." };
  return { personName, occasion: raw.occasion as Occasion, label, month, day, remindDays };
}
