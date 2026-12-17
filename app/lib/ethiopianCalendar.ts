import type { Lang } from "./i18n";

// Dates are always kept as Gregorian days (YYYY-MM-DD); people choose which calendar they pick and
// read them in. The Ethiopian year has 12 months of 30 days, then Pagume with 5 (6 before a leap year).

export type CalendarKind = "gregorian" | "ethiopian";
export type EthiopianDay = { year: number; month: number; day: number };

const monthNames: Record<Lang, string[]> = {
  en: ["Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit", "Megabit", "Miyazya", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume"],
  am: ["መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜን"],
};

export const ethiopianMonth = (month: number, lang: Lang) => monthNames[lang][month - 1];

/** Julian day numbers: of 1 January 1970, and of the day the Ethiopian count starts from. */
const UNIX_DAY = 2440588;
const EPOCH = 1723856;

export const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

export function toEthiopian(day: string): EthiopianDay {
  const since = Date.parse(day) / 86_400_000 + UNIX_DAY - EPOCH;
  const inCycle = since % 1461;
  const lastOfCycle = Math.floor(inCycle / 1460);
  const inYear = (inCycle % 365) + 365 * lastOfCycle;
  return {
    year: 4 * Math.floor(since / 1461) + Math.floor(inCycle / 365) - lastOfCycle,
    month: Math.floor(inYear / 30) + 1,
    day: (inYear % 30) + 1,
  };
}

export function fromEthiopian({ year, month, day }: EthiopianDay): string {
  const number = EPOCH + 365 * year + Math.floor(year / 4) + 30 * (month - 1) + day - 1;
  return new Date((number - UNIX_DAY) * 86_400_000).toISOString().slice(0, 10);
}

export const ethiopianMonthLength = (year: number, month: number) => (month < 13 ? 30 : year % 4 === 3 ? 6 : 5);

type Look = { weekday?: boolean; year?: boolean; short?: boolean };

/** A day in the chosen calendar: "19 December 2026" or "10 Tahsas 2019". */
export function showDay(day: string, lang: Lang, calendar: CalendarKind, { weekday = false, year = true, short = false }: Look = {}): string {
  const noon = new Date(`${day}T12:00:00Z`);
  const locale = lang === "am" ? "am-ET" : "en-GB";
  if (calendar === "gregorian") {
    return noon.toLocaleDateString(locale, {
      timeZone: "UTC", day: "numeric", month: short ? "short" : "long", ...(year ? { year: "numeric" } : {}), ...(weekday ? { weekday: "short" } : {}),
    });
  }
  const date = toEthiopian(day);
  const name = ethiopianMonth(date.month, lang);
  const text = lang === "am" ? `${name} ${date.day}` : `${date.day} ${name}`;
  return `${weekday ? `${noon.toLocaleDateString(locale, { timeZone: "UTC", weekday: "short" })}, ` : ""}${text}${year ? (lang === "am" ? `፣ ${date.year} ዓ.ም.` : ` ${date.year}`) : ""}`;
}

/** A moment in the chosen calendar, with its time, where the reader is (or in timeZone). */
export function showMoment(moment: string | Date, lang: Lang, calendar: CalendarKind, look: Look & { timeZone?: string } = {}): string {
  const date = new Date(moment);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: look.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const time = date.toLocaleTimeString(lang === "am" ? "am-ET" : "en-US", { timeZone: look.timeZone, hour: "numeric", minute: "2-digit", hour12: true });
  return `${showDay(day, lang, calendar, look)}, ${time}`;
}
