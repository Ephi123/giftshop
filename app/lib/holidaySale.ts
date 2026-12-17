import { showDay, type CalendarKind } from "./ethiopianCalendar";
import type { Lang, Translate } from "./i18n";
import { defaultCustomLook, isSaleTemplate, readCustomLook, type CustomLook, type SaleTemplate } from "./saleTemplates";

// The holiday sale set in Admin → Holiday sale: a percent off the products of chosen
// categories (some left out) between two dates. The server takes it off the prices it
// sends, so the shop, the bag and the order all use the same sale price.

export type HolidaySale = {
  name: string;
  /** The name in Amharic; empty to show the English one. */
  nameAm: string;
  /** The wish shown with the sale ("Merry Christmas!"), in English and Amharic; may be empty. */
  greeting: string;
  greetingAm: string;
  /** The look the admin chose. */
  template: SaleTemplate;
  /** The admin's own look, shown when the template is "custom". */
  custom: CustomLook;
  percent: number;
  /** First and last day (YYYY-MM-DD), in Ethiopian time. */
  startsOn: string;
  endsOn: string;
  enabled: boolean;
  /** Everything in these categories is on sale… */
  categoryIds: string[];
  /** …except these products. */
  excludedProductIds: string[];
  /** Whether the shop's ready-made packages are on sale too. */
  packages: boolean;
};

/** What customers see: the sale running now, or a coming one they were told about. */
export type PublicSale = Pick<HolidaySale, "name" | "nameAm" | "greeting" | "greetingAm" | "template" | "custom" | "percent" | "startsOn" | "endsOn"> & {
  running: boolean;
  /** The whole shop is on sale. */
  everything: boolean;
  /** Names of the categories on sale. */
  categories: string[];
};

/** Telling customers about the sale, for the admin. */
export type SaleAnnouncement = {
  notifiedAt: string | null;
  emailedAt: string | null;
  waiting: number;
  sent: number;
  failed: number;
  /** Why sending stopped, if it did. */
  error: string | null;
  /** How many customers would get a notification, and an email. */
  customers: number;
  emails: number;
  /** Why this shop can't send emails yet, if so. */
  emailProblem: string | null;
};

export type SaleCatalogCategory = { id: string; name: string; products: { id: string; name: string; price: number }[] };
export type HolidaySaleAdminData = { sale: HolidaySale | null; catalog: SaleCatalogCategory[]; announcement: SaleAnnouncement };

export const saleLimits = { name: 60, greeting: 120, percent: 90 } as const;

/** A birr price with the percent taken off, to the cent. */
export function salePrice(price: number, percent: number): number {
  return Math.max(0.01, Math.round(price * (100 - percent)) / 100);
}

/** The item at its sale price, keeping the usual one to show crossed out. No percent: not on sale. */
export function putOnSale<T extends { price: number }>(item: T, percent: number | null): T & { regularPrice?: number } {
  return percent ? { ...item, price: salePrice(item.price, percent), regularPrice: item.price } : item;
}

/** Every sale that changes prices today. */
export type ActiveSale = {
  /** Mesob's holiday sale, when it is on. */
  mesob: HolidaySale | null;
  /** Each shop owner's products and packages: the percent off in their own sale, or null. Mesob's sale leaves them alone. */
  owned: Map<string, number | null>;
};

/** The percent off a product, or null when it isn't on sale. */
export function percentOff(sale: ActiveSale | null, productId: string, categoryId: string): number | null {
  if (!sale) return null;
  if (sale.owned.has(productId)) return sale.owned.get(productId) ?? null;
  const { mesob } = sale;
  return mesob && mesob.categoryIds.includes(categoryId) && !mesob.excludedProductIds.includes(productId) ? mesob.percent : null;
}

/** The percent off a ready-made package, or null when it isn't on sale. */
export function packagePercentOff(sale: ActiveSale | null, packageId: string): number | null {
  if (!sale) return null;
  if (sale.owned.has(packageId)) return sale.owned.get(packageId) ?? null;
  return sale.mesob?.packages ? sale.mesob.percent : null;
}

/** Today's date in Ethiopia (UTC+3, no daylight saving). */
export const todayInEthiopia = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

export const saleIsOn = (sale: Pick<HolidaySale, "enabled" | "startsOn" | "endsOn">, today: string) => sale.enabled && sale.startsOn <= today && today <= sale.endsOn;

export const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 5000 &&
  value.every((id) => typeof id === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id));

export function validateHolidaySale(value: unknown): { sale: HolidaySale } | { error: string } {
  const input = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  // On one line: the name also goes into notifications and email subjects.
  const oneLine = (text: unknown) => (typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "");
  const name = oneLine(input.name);
  const nameAm = oneLine(input.nameAm);
  const greeting = oneLine(input.greeting);
  const greetingAm = oneLine(input.greetingAm);
  const template = input.template ?? "tilet";
  const custom = input.custom === undefined ? defaultCustomLook : readCustomLook(input.custom);
  const { percent, startsOn, endsOn, categoryIds, excludedProductIds } = input;
  if (!name) return { error: "Enter the holiday's name." };
  if (name.length > saleLimits.name || nameAm.length > saleLimits.name) return { error: `Keep the name under ${saleLimits.name} characters.` };
  if (greeting.length > saleLimits.greeting || greetingAm.length > saleLimits.greeting) return { error: `Keep the wish under ${saleLimits.greeting} characters.` };
  if (!isSaleTemplate(template)) return { error: "Choose one of the templates." };
  if (!custom) return { error: "Choose a border and three colours for your own template." };
  if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 1 || percent > saleLimits.percent) {
    return { error: `Enter the percent off as a whole number from 1 to ${saleLimits.percent}.` };
  }
  if (!isDate(startsOn) || !isDate(endsOn)) return { error: "Choose the first and the last day of the sale." };
  if (endsOn < startsOn) return { error: "The last day can't be before the first day." };
  if (!isIdList(categoryIds) || !isIdList(excludedProductIds)) return { error: "The chosen categories or products aren't valid." };
  const packages = input.packages === true;
  if (!categoryIds.length && !packages) return { error: "Choose at least one category to put on sale." };
  return { sale: { name, nameAm, greeting, greetingAm, template, custom, percent, startsOn, endsOn, enabled: input.enabled === true, categoryIds, excludedProductIds, packages } };
}

export function isPublicSale(value: unknown): value is PublicSale {
  if (typeof value !== "object" || value === null) return false;
  const sale = value as Record<string, unknown>;
  return typeof sale.name === "string" && typeof sale.nameAm === "string" &&
    typeof sale.greeting === "string" && typeof sale.greetingAm === "string" && isSaleTemplate(sale.template) && readCustomLook(sale.custom) !== null && typeof sale.percent === "number" &&
    typeof sale.startsOn === "string" && typeof sale.endsOn === "string" && Array.isArray(sale.categories);
}

/** The admin's wish in the reader's language, or in the other one when only that was written. */
export const wishOf = (sale: Pick<HolidaySale, "greeting" | "greetingAm">, lang: Lang) =>
  (lang === "am" ? sale.greetingAm || sale.greeting : sale.greeting || sale.greetingAm);

/** "7 January", for a sale's first or last day. */
export const saleDay = (date: string, lang: Lang, calendar: CalendarKind = "gregorian") => showDay(date, lang, calendar, { year: false });

/** The sale in words: "Genna sale: 20% off selected products", "from 1 January to 7 January". */
export function describeSale(sale: PublicSale, lang: Lang, t: Translate): { title: string; dates: string } {
  const values = { holiday: lang === "am" && sale.nameAm ? sale.nameAm : t(sale.name), percent: sale.percent };
  const day = (date: string) => saleDay(date, lang);
  return {
    title: sale.everything
      ? t("{holiday} sale: {percent}% off all products", values)
      : t("{holiday} sale: {percent}% off selected products", values),
    dates: sale.running
      ? t("until {date}", { date: day(sale.endsOn) })
      : t("from {start} to {end}", { start: day(sale.startsOn), end: day(sale.endsOn) }),
  };
}
