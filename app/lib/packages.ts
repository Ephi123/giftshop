import type { GiftFit } from "./giftFinder";
import { lineTotal, quantityStep, roundQuantity, type SaleUnit, soldByAmount, unitField } from "./units";

// Packages: made by Mesob, or by a shop owner from their own products (e.g. Asbeza: tef, shiro, berbere; Valentine: roses, candle,
// chocolate) with a package price, and customers' own named packages. Shared by the
// shop and the server, so a budget always scales to the same amounts on both.

/** One product in a package, with what the shop needs to show and price it. */
export type PackageLine = {
  productId: string;
  name: string;
  image: string;
  /** Per package: whole numbers, or an amount (kg, litres…) for measured units. */
  quantity: number;
  unit?: SaleUnit;
  unitStep: number;
  /** The product's own price (per piece or per kg), in birr. */
  price: number;
  /** Whether it can be ordered now (on sale and in stock for this amount). */
  available: boolean;
};

export type ShopPackage = {
  id: string;
  name: string;
  description: string;
  image: string;
  tag?: string;
  /** Package price in birr for the amounts in items. */
  price: number;
  /** During a holiday sale: the usual price. */
  regularPrice?: number;
  /** Asbeza-style: the customer may enter a budget and the amounts scale to it. */
  allowBudget: boolean;
  active: boolean;
  items: PackageLine[];
  /** Who it is a good gift for, set by the admin; absent: not set yet, so everyone. */
  fit?: GiftFit;
  /** Admin view: how many times it has been ordered. */
  orderCount?: number;
  /** The shop owner who made it, and their public page; absent: Mesob. */
  seller?: string;
  sellerId?: string;
};

/** A shop owner's package with its approval, for the owner and the admin. */
export type OwnerPackage = ShopPackage & {
  /** The owner shows it; customers see it once it is approved too. */
  ownerActive: boolean;
  review: "waiting" | "approved" | "not-approved";
  reviewNote: string | null;
  updatedAt: string;
};

export type PackageForReview = OwnerPackage & { ownerName: string; ownerPhone: string };

/** What an order line of a package lists (per package). */
export type PackageContent = { productId: string; name: string; quantity: number; unit?: SaleUnit };

export const packageLimits = { name: 80, customName: 60, description: 400, tag: 30, items: 20, perOrder: 20 } as const;

/** What the items would cost on their own. */
export function itemsTotal(items: { price: number; quantity: number }[]): number {
  return Math.round(items.reduce((sum, item) => sum + lineTotal(item.price, item.quantity), 0) * 100) / 100;
}

type Scalable = { price: number; quantity: number; unit?: SaleUnit; unitStep?: number };

export type BudgetResult =
  | { ok: true; quantities: number[]; price: number }
  | { ok: false; minimum: number };

const MAX_KG = 500;
const MAX_PIECES = 50;

/**
 * Scales a package to a customer's budget (birr): every item keeps its share, in
 * its own steps (500 g, 1 kg, whole pieces), at the package's discount. Then any
 * budget left is spent a step at a time on the items that fell furthest behind.
 * If even one step of everything costs more than the budget, says the minimum.
 */
export function scaleToBudget(items: Scalable[], packagePrice: number, budget: number): BudgetResult {
  const base = itemsTotal(items);
  if (!items.length || base <= 0 || packagePrice <= 0) return { ok: false, minimum: 0 };
  const ratio = packagePrice / base;
  const steps = items.map((item) => quantityStep({ saleUnit: item.unit, unitStep: item.unitStep }));
  const caps = items.map((item) => (soldByAmount({ saleUnit: item.unit }) ? MAX_KG : MAX_PIECES));
  const priceOf = (quantities: number[]) =>
    Math.round(items.reduce((sum, item, index) => sum + lineTotal(item.price, quantities[index]), 0) * ratio * 100) / 100;

  const minimum = priceOf(steps);
  if (!(budget >= minimum)) return { ok: false, minimum };

  const factor = budget / packagePrice;
  const quantities = items.map((item, index) => {
    const step = steps[index];
    const wanted = Math.floor(roundQuantity(item.quantity * factor / step) + 1e-9) * step;
    return roundQuantity(Math.min(caps[index], Math.max(step, wanted)));
  });
  // Shrink if the minimum steps pushed it over (largest share first).
  for (let guard = 0; priceOf(quantities) > budget + 1e-9 && guard < 2000; guard += 1) {
    let index = -1;
    let most = 0;
    quantities.forEach((quantity, i) => {
      const share = quantity / (items[i].quantity * factor);
      if (quantity - steps[i] >= steps[i] - 1e-9 && share > most) { most = share; index = i; }
    });
    if (index < 0) break;
    quantities[index] = roundQuantity(quantities[index] - steps[index]);
  }
  // Spend what's left: one step to the item furthest below its share, while it fits.
  for (let guard = 0; guard < 2000; guard += 1) {
    let index = -1;
    let least = Infinity;
    quantities.forEach((quantity, i) => {
      if (quantity + steps[i] > caps[i] + 1e-9) return;
      const next = quantities.slice();
      next[i] = roundQuantity(quantity + steps[i]);
      if (priceOf(next) > budget + 1e-9) return;
      const share = quantity / (items[i].quantity * factor);
      if (share < least) { least = share; index = i; }
    });
    if (index < 0) break;
    quantities[index] = roundQuantity(quantities[index] + steps[index]);
  }
  return { ok: true, quantities, price: priceOf(quantities) };
}

/** A package in the customer's bag (kept in this browser until the order is placed). */
export type PackageCartEntry = {
  key: string;
  kind: "package" | "custom";
  /** Admin package id (kind "package"). */
  packageId?: string;
  /** Budget in birr, when the customer scaled an Asbeza-style package. */
  budget?: number;
  name: string;
  image: string;
  /** Price of one package in birr when it was added (the server works it out again). */
  price: number;
  /** Contents of one package. */
  items: PackageContent[];
  /** How many of this package. */
  quantity: number;
  /** A shop owner's package: their public page id (for their promo codes). */
  sellerId?: string;
};

export const packageCartStorageKey = "mesbo-package-cart";

export function isPackageCartEntry(value: unknown): value is PackageCartEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.key === "string" &&
    (entry.kind === "package" || entry.kind === "custom") &&
    (entry.packageId === undefined || typeof entry.packageId === "string") &&
    (entry.budget === undefined || (typeof entry.budget === "number" && entry.budget > 0)) &&
    typeof entry.name === "string" &&
    typeof entry.image === "string" &&
    typeof entry.price === "number" && entry.price > 0 &&
    Array.isArray(entry.items) && entry.items.length > 0 &&
    entry.items.every((item) => typeof item === "object" && item !== null &&
      typeof (item as PackageContent).productId === "string" &&
      typeof (item as PackageContent).name === "string" &&
      typeof (item as PackageContent).quantity === "number" && (item as PackageContent).quantity > 0) &&
    typeof entry.quantity === "number" && Number.isInteger(entry.quantity) && entry.quantity > 0;
}

/**
 * The bag's packages at today's prices: they were priced when they were added, and a
 * holiday sale may have started or ended since. Ones no longer sold stay as they are;
 * the order says so.
 */
export function repricePackageCart(
  entries: PackageCartEntry[],
  products: { id: string; price: number }[],
  packages: ShopPackage[],
): PackageCartEntry[] {
  return entries.map((entry) => {
    if (entry.kind === "custom") {
      const lines = entry.items.flatMap((item) => {
        const product = products.find((candidate) => candidate.id === item.productId);
        return product ? [{ price: product.price, quantity: item.quantity }] : [];
      });
      return lines.length === entry.items.length ? { ...entry, price: itemsTotal(lines) } : entry;
    }
    const found = packages.find((candidate) => candidate.id === entry.packageId);
    if (!found) return entry;
    const pkg = found;
    entry = { ...entry, ...(pkg.sellerId ? { sellerId: pkg.sellerId } : {}) };
    if (!entry.budget) return { ...entry, price: pkg.price };
    const scaled = scaleToBudget(pkg.items, pkg.price, entry.budget);
    return scaled.ok ? { ...entry, price: scaled.price, items: packageContents(pkg, scaled.quantities) } : entry;
  });
}

/** What a package holds, at its own amounts or ones fitted to a budget. */
export const packageContents = (pkg: ShopPackage, quantities?: number[]): PackageContent[] =>
  pkg.items.map((item, index) => ({ productId: item.productId, name: item.name, quantity: quantities ? quantities[index] : item.quantity, ...unitField(item.unit) }));

export function readPackageCart(): PackageCartEntry[] {
  const stored = window.localStorage.getItem(packageCartStorageKey);
  if (!stored) return [];
  const parsed: unknown = JSON.parse(stored);
  return Array.isArray(parsed) ? parsed.filter(isPackageCartEntry) : [];
}

export function savePackageCart(entries: PackageCartEntry[]): void {
  window.localStorage.setItem(packageCartStorageKey, JSON.stringify(entries));
}

/** The bag with one more of a package. */
export const addToPackageCart = (entries: PackageCartEntry[], entry: PackageCartEntry): PackageCartEntry[] =>
  entries.some((existing) => existing.key === entry.key)
    ? entries.map((existing) => (existing.key === entry.key ? { ...existing, quantity: Math.min(packageLimits.perOrder, existing.quantity + 1) } : existing))
    : [...entries, entry];

/** What the order request sends for each package; the server prices it again. */
export function packageOrderRequest(entry: PackageCartEntry) {
  return entry.kind === "package"
    ? { kind: "package" as const, packageId: entry.packageId, ...(entry.budget ? { budget: entry.budget } : {}), quantity: entry.quantity }
    : { kind: "custom" as const, name: entry.name, items: entry.items.map((item) => ({ productId: item.productId, quantity: item.quantity })), quantity: entry.quantity };
}
