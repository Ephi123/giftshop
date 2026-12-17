import { isDate, saleLimits } from "./holidaySale";
import type { CustomLook, SaleTemplate } from "./saleTemplates";
import type { SellerKind } from "./sellers";

// A shop's or a service business's own sale: a percent off all or some of what they sell between
// two days. It changes their prices by itself; Mesob chooses which of them also show at the top
// of the home page, and in which template (Admin → Holiday sale).

export type OwnerSale = {
  name: string;
  nameAm: string;
  percent: number;
  /** First and last day (YYYY-MM-DD), in Ethiopian time. */
  startsOn: string;
  endsOn: string;
  enabled: boolean;
  /** Services, or products and packages. Empty: everything they sell, also what they add later. */
  itemIds: string[];
};

/** The owner's sale, and whether Mesob shows it at the top of the home page. */
export type OwnerSaleState = { sale: OwnerSale | null; onHome: boolean };

type Look = { template: SaleTemplate; custom: CustomLook };

/** An owner's sale in Admin → Holiday sale. */
export type HomeSaleChoice = Omit<OwnerSale, "itemIds"> & {
  ownerId: string;
  kind: SellerKind;
  businessName: string;
  pageId: string;
  /** How many things are on sale; null: everything they sell. */
  items: number | null;
  /** How it shows on the home page; null: it doesn't. */
  look: Look | null;
};

/** An owner's sale at the top of the home page. */
export type HomeSale = Look & Pick<OwnerSale, "name" | "nameAm" | "percent" | "endsOn"> & {
  kind: SellerKind;
  sellerId: string;
  sellerName: string;
  /** How many things are on sale, and pictures of some of them. */
  count: number;
  pictures: { name: string; image: string }[];
};

const oneLine = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

/** Checks what an owner typed; used by the form and again by the server. all: everything they sell. */
export function checkOwnerSale(value: unknown): { sale: OwnerSale } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const name = oneLine(raw.name);
  const nameAm = oneLine(raw.nameAm);
  const { percent, startsOn, endsOn, itemIds } = raw;
  if (!name) return { error: "Enter the name of the sale." };
  if (name.length > saleLimits.name || nameAm.length > saleLimits.name) return { error: "Keep the name of the sale under 60 characters." };
  if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 1 || percent > saleLimits.percent) {
    return { error: "Enter the percent off as a whole number from 1 to 90." };
  }
  if (!isDate(startsOn) || !isDate(endsOn)) return { error: "Choose the first and the last day of the sale." };
  if (endsOn < startsOn) return { error: "The last day can't be before the first day." };
  if (!Array.isArray(itemIds) || itemIds.length > 500 || !itemIds.every(isUuid)) return { error: "Choose what is on sale again." };
  if (raw.all !== true && !itemIds.length) return { error: "Choose at least one thing to put on sale." };
  return { sale: { name, nameAm, percent, startsOn, endsOn, enabled: raw.enabled !== false, itemIds: raw.all === true ? [] : [...new Set(itemIds)] } };
}
