// Gift-giving occasions in Ethiopia, with their Gregorian dates, for the sales
// dashboard ("which holiday sells most"). Sales count in the week up to and
// including the day, when people buy and send gifts.

export type HolidayKey =
  | "enkutatash" | "meskel" | "genna" | "timket" | "valentine" | "adwa"
  | "fasika" | "eid-al-fitr" | "eid-al-adha";

export const holidayNames: Record<HolidayKey, { en: string; am: string }> = {
  enkutatash: { en: "Enkutatash (New Year)", am: "እንቁጣጣሽ" },
  meskel: { en: "Meskel", am: "መስቀል" },
  genna: { en: "Genna (Christmas)", am: "ገና" },
  timket: { en: "Timket (Epiphany)", am: "ጥምቀት" },
  valentine: { en: "Valentine's Day", am: "የፍቅረኞች ቀን" },
  adwa: { en: "Adwa Victory Day", am: "የዓድዋ ድል" },
  fasika: { en: "Fasika (Easter)", am: "ፋሲካ" },
  "eid-al-fitr": { en: "Eid al-Fitr", am: "ዒድ አልፈጥር" },
  "eid-al-adha": { en: "Eid al-Adha (Arefa)", am: "ዒድ አልአድሃ (አረፋ)" },
};

/** What the shop wishes its customers on each holiday; the admin can change the words. */
export const holidayWishes: Record<HolidayKey, { en: string; am: string }> = {
  enkutatash: { en: "Happy New Year!", am: "መልካም አዲስ ዓመት!" },
  meskel: { en: "Happy Meskel!", am: "መልካም የመስቀል በዓል!" },
  genna: { en: "Merry Christmas!", am: "መልካም የገና በዓል!" },
  timket: { en: "Happy Timket!", am: "መልካም የጥምቀት በዓል!" },
  valentine: { en: "Happy Valentine's Day!", am: "መልካም የፍቅረኞች ቀን!" },
  adwa: { en: "Happy Adwa Victory Day!", am: "መልካም የዓድዋ ድል በዓል!" },
  fasika: { en: "Happy Easter!", am: "መልካም የትንሣኤ በዓል!" },
  "eid-al-fitr": { en: "Eid Mubarak!", am: "ዒድ ሙባረክ!" },
  "eid-al-adha": { en: "Eid Mubarak!", am: "ዒድ ሙባረክ!" },
};

/** Days counted for each holiday: the day itself and the 6 days before it. */
export const HOLIDAY_WINDOW_DAYS = 7;

// The Islamic holidays follow the moon; these are the expected dates (Ethiopia's
// observed day can differ by one). Add later years here.
const EID_AL_FITR: Record<number, string> = {
  2023: "2023-04-21", 2024: "2024-04-10", 2025: "2025-03-30", 2026: "2026-03-20",
  2027: "2027-03-10", 2028: "2028-02-27", 2029: "2029-02-15", 2030: "2030-02-05",
};
const EID_AL_ADHA: Record<number, string> = {
  2023: "2023-06-28", 2024: "2024-06-16", 2025: "2025-06-06", 2026: "2026-05-27",
  2027: "2027-05-16", 2028: "2028-05-05", 2029: "2029-04-24", 2030: "2030-04-13",
};

const iso = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** Orthodox Easter (Fasika): Julian computus, moved to the Gregorian calendar (1900–2099). */
export function fasika(year: number): string {
  const a = year % 4, b = year % 7, c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  const date = new Date(Date.UTC(year, month - 1, day + 13));
  return date.toISOString().slice(0, 10);
}

/** The holidays of one Gregorian year, with their dates (YYYY-MM-DD). */
export function holidaysInYear(year: number): { key: HolidayKey; date: string }[] {
  // The Ethiopian leap day falls in the September before a Gregorian leap year,
  // which moves the holidays from then until February one day later.
  const lateSeptember = (year + 1) % 4 === 0;
  const lateJanuary = year % 4 === 0;
  const list: { key: HolidayKey; date: string }[] = [
    { key: "genna", date: iso(year, 1, 7) },
    { key: "timket", date: iso(year, 1, lateJanuary ? 20 : 19) },
    { key: "valentine", date: iso(year, 2, 14) },
    { key: "adwa", date: iso(year, 3, 2) },
    { key: "fasika", date: fasika(year) },
    { key: "enkutatash", date: iso(year, 9, lateSeptember ? 12 : 11) },
    { key: "meskel", date: iso(year, 9, lateSeptember ? 28 : 27) },
  ];
  if (EID_AL_FITR[year]) list.push({ key: "eid-al-fitr", date: EID_AL_FITR[year] });
  if (EID_AL_ADHA[year]) list.push({ key: "eid-al-adha", date: EID_AL_ADHA[year] });
  return list.sort((x, y) => x.date.localeCompare(y.date));
}
