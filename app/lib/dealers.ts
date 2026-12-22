// Dealers and promo codes: what the pages and the server share.
//
// A dealer shares products with their code (?ref=CODE on the link). An order bought with it gives
// the dealer part of Mesob's service charge and of the price of Mesob's own products (percents set
// by the admin), and part of each owner's items (the percent that owner chose, from what they earn).
// A promo code takes a percent off: Mesob's off the whole bag, an owner's off only their items.

export const dealerLimits = {
  howShare: { min: 10, max: 500 },
  /** The admin's percents. */
  servicePercent: { min: 0, max: 100 },
  productPercent: { min: 0, max: 50 },
  /** What an owner gives dealers from their items. */
  ownerPercent: { min: 0, max: 50 },
} as const;

export const promoLimits = { code: { min: 4, max: 16 }, percent: { min: 1, max: 90 }, maxUses: { max: 100000 } } as const;

/** How long a dealer's link counts after someone opens it. */
export const DEALER_LINK_DAYS = 30;
export const DEALER_REF_KEY = "mesob-dealer";

export type DealerStatus = "waiting" | "approved" | "refused" | "stopped";

export type DealerSettings = { servicePercent: number; productPercent: number };

export type DealerEarning = {
  orderNumber: string;
  placedAt: string;
  amount: number;
  /** Counts toward the balance once the order is delivered (or its booking done). */
  ready: boolean;
  /** Cancelled or not paid: it doesn't count. */
  counted: boolean;
};

export type DealerMe =
  | { status: "none"; settings: DealerSettings }
  | {
    status: DealerStatus;
    code: string;
    howShare: string;
    note: string | null;
    appliedAt: string;
    settings: DealerSettings;
    /** Owners who give dealers a share of their items. */
    owners: { name: string; kind: "shop" | "service"; percent: number; pageId: string | null }[];
    orders: number;
    earnings: DealerEarning[];
  };

export type AdminDealer = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  code: string;
  status: DealerStatus;
  howShare: string;
  note: string | null;
  appliedAt: string;
  orders: number;
  earned: number;
};

export type PromoKind = "mesob" | "shop" | "service";

export type PromoCode = {
  id: string;
  code: string;
  percent: number;
  maxUses: number | null;
  endsOn: string | null;
  active: boolean;
  uses: number;
  createdAt: string;
  /** Admin view of owners' codes. */
  ownerName?: string;
  kind?: PromoKind;
};

/** What checkout needs to work out a promo code's discount on the bag. */
export type PromoCheck = {
  code: string;
  percent: number;
  kind: PromoKind;
  /** The shop owner's or service owner's public page id (their items carry it as sellerId); absent: the whole bag. */
  ownerPageId?: string;
  ownerName?: string;
};

/** One thing in the bag: its price there, and whose it is (a shop's or a service business's), or Mesob's. */
export type BagLine = { ownerKind: "shop" | "service" | null; owner: string | null; amount: number };

/**
 * A promo code's discount on the bag: Mesob's code takes its percent off everything; an owner's
 * code only off that owner's items. owner is whatever both sides compare (page id or account id).
 */
export function promoDiscount(promo: { percent: number; kind: PromoKind; owner?: string | null }, lines: BagLine[]): number {
  const base = lines
    .filter((line) => promo.kind === "mesob" || (line.ownerKind === promo.kind && line.owner !== null && line.owner === promo.owner))
    .reduce((sum, line) => sum + line.amount, 0);
  return percentOf(Math.round(base * 100) / 100, promo.percent);
}

export type DealerCheck = { code: string; name: string };

/** A code as people type it: letters and digits, upper case. */
export const normalizeCode = (value: unknown) => (typeof value === "string" ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");

/** The discount, in birr, of a percent off an amount. */
export const percentOf = (amount: number, percent: number) => Math.round(amount * percent) / 100;

export type PromoInput = { code: string; percent: number; maxUses: number | null; endsOn: string | null };

export function checkPromoInput(value: unknown, today = new Date().toISOString().slice(0, 10)): PromoInput | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const code = normalizeCode(raw.code);
  if (code.length < promoLimits.code.min || code.length > promoLimits.code.max) return { error: "A promo code has 4 to 16 letters and digits." };
  const percent = Number(raw.percent);
  if (!Number.isInteger(percent) || percent < promoLimits.percent.min || percent > promoLimits.percent.max) return { error: "The discount is a whole percent from 1 to 90." };
  const uses = raw.maxUses === null || raw.maxUses === undefined || raw.maxUses === "" ? null : Number(raw.maxUses);
  if (uses !== null && (!Number.isInteger(uses) || uses < 1 || uses > promoLimits.maxUses.max)) return { error: "How many times it can be used is a whole number, or leave it empty for no limit." };
  const endsOn = typeof raw.endsOn === "string" && raw.endsOn ? raw.endsOn : null;
  if (endsOn !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(endsOn) || Number.isNaN(Date.parse(endsOn)) || endsOn < today)) return { error: "The last day can't be in the past." };
  return { code, percent, maxUses: uses, endsOn };
}

/** A percent with up to 2 decimals, inside the limits; null when it isn't one. */
export function checkPercent(value: unknown, limits: { min: number; max: number }): number | null {
  const percent = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(percent) || percent < limits.min || percent > limits.max || Math.round(percent * 100) !== percent * 100) return null;
  return percent;
}

export const isPromoActiveBody = (value: unknown): value is { active: boolean } =>
  typeof value === "object" && value !== null && typeof (value as { active?: unknown }).active === "boolean";
