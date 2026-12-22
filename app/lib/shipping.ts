import { distanceMeters } from "./server/tracking";

// Shipping fee: a starting price plus a price per kilometre, in birr, set in Admin → Charges &
// shipping for each parcel size (small, medium, large, very large). Each item is measured from
// where it is sold (Mesob's shop, or the shop owner's city); the order pays the highest of its
// items' fees. The checkout shows the fee with the same function the server charges with.

export type ShippingPoint = { latitude: number; longitude: number };

/** How big a product is to carry: its delivery price follows. */
export const parcelSizes = ["small", "medium", "large", "xl"] as const;
export type ParcelSize = (typeof parcelSizes)[number];
export const isParcelSize = (value: unknown): value is ParcelSize => parcelSizes.includes(value as ParcelSize);
export const parcelNames: Record<ParcelSize, string> = { small: "Small", medium: "Medium", large: "Large", xl: "Very large" };
export const parcelHints: Record<ParcelSize, string> = {
  small: "Fits in a bag: jewellery, perfume, cards",
  medium: "Carried in one hand: flowers, a cake, clothes",
  large: "Needs both arms or a motorbike: hampers, baskets",
  xl: "Needs a car: furniture, big appliances",
};

export type SizeRate = { initialPrice: number; pricePerKm: number };

export type ShippingRates = {
  /** Charged on every order, whatever the distance (birr). */
  initialPrice: number;
  /** Added for each kilometre (birr). */
  pricePerKm: number;
  /** Where deliveries start. Needed when pricePerKm is above 0. */
  shop: ShippingPoint | null;
  /** Medium, large and very large parcels' prices; small ones use initialPrice and pricePerKm. */
  sizes?: Partial<Record<Exclude<ParcelSize, "small">, SizeRate>>;
};

/** One thing to bring: its parcel size, and where it is sold (null: Mesob's own shop). */
export type ShippingItem = { parcel: ParcelSize; from: ShippingPoint | null };

/** The prices for a parcel size (a size without its own prices costs what a small one does). */
export function rateFor(rates: ShippingRates, parcel: ParcelSize): SizeRate {
  const own = parcel === "small" ? undefined : rates.sizes?.[parcel];
  return own ?? { initialPrice: rates.initialPrice, pricePerKm: rates.pricePerKm };
}

export type ShippingQuote = { fee: number; km: number | null };

export const noShipping: ShippingRates = { initialPrice: 0, pricePerKm: 0, shop: null };
export const shippingLimits = { initialPrice: 100_000, pricePerKm: 10_000 };

/** The distance matters, so the customer has to pin the delivery spot. */
export const shippingNeedsPin = (rates: ShippingRates) => rates.shop !== null && parcelSizes.some((parcel) => rateFor(rates, parcel).pricePerKm > 0);

/** Straight-line distance in km, to one decimal (the number the customer sees). */
export function shippingKm(from: ShippingPoint, to: ShippingPoint): number {
  return Math.round(distanceMeters(from, to) / 100) / 10;
}

export function feeForKm(rates: Pick<ShippingRates, "initialPrice" | "pricePerKm">, km: number): number {
  return Math.round((rates.initialPrice + rates.pricePerKm * km) * 100) / 100;
}

/**
 * The fee for a delivery spot, or null while a pin is still needed to work it out. Each item's
 * fee is its size's price for the distance from where it is sold; the order pays the highest.
 */
export function quoteShipping(rates: ShippingRates, to: ShippingPoint | null, items: ShippingItem[] = [{ parcel: "small", from: null }]): ShippingQuote | null {
  let best: ShippingQuote | null = null;
  for (const item of items.length ? items : [{ parcel: "small" as const, from: null }]) {
    const rate = rateFor(rates, item.parcel);
    const from = item.from ?? rates.shop;
    let quote: ShippingQuote;
    if (rate.pricePerKm > 0 && from) {
      if (!to) return null;
      const km = shippingKm(from, to);
      quote = { fee: feeForKm(rate, km), km };
    } else quote = { fee: feeForKm(rate, 0), km: null };
    if (!best || quote.fee > best.fee) best = quote;
  }
  return best;
}

const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

const isPrice = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;

export function validateShippingRates(input: unknown): { rates: ShippingRates } | { error: string } {
  if (typeof input !== "object" || input === null) return { error: "Enter the shipping prices." };
  const record = input as Record<string, unknown>;
  if (!isPrice(record.initialPrice, shippingLimits.initialPrice)) {
    return { error: `The initial price must be between 0 and ${shippingLimits.initialPrice.toLocaleString("en-US")} birr.` };
  }
  if (!isPrice(record.pricePerKm, shippingLimits.pricePerKm)) {
    return { error: `The price per kilometre must be between 0 and ${shippingLimits.pricePerKm.toLocaleString("en-US")} birr.` };
  }
  let shop: ShippingPoint | null = null;
  if (record.shop !== null && record.shop !== undefined) {
    const point = record.shop as Record<string, unknown>;
    if (!isCoordinate(point.latitude, 90) || !isCoordinate(point.longitude, 180)) return { error: "The shop's map pin isn't valid." };
    shop = { latitude: point.latitude, longitude: point.longitude };
  }
  const cents = (value: number) => Math.round(value * 100) / 100;
  // The bigger sizes, each with both prices or left out.
  const sizes: NonNullable<ShippingRates["sizes"]> = {};
  if (record.sizes !== undefined && record.sizes !== null) {
    if (typeof record.sizes !== "object") return { error: "Enter the prices for each size again." };
    for (const [parcel, value] of Object.entries(record.sizes as Record<string, unknown>)) {
      if (!isParcelSize(parcel) || parcel === "small" || value === null || value === undefined) continue;
      const rate = value as Record<string, unknown>;
      if (!isPrice(rate.initialPrice, shippingLimits.initialPrice) || !isPrice(rate.pricePerKm, shippingLimits.pricePerKm)) {
        return { error: `Enter both prices for ${parcelNames[parcel].toLowerCase()} parcels (0 or more birr).` };
      }
      sizes[parcel] = { initialPrice: cents(rate.initialPrice), pricePerKm: cents(rate.pricePerKm) };
    }
  }
  const rates: ShippingRates = { initialPrice: cents(record.initialPrice), pricePerKm: cents(record.pricePerKm), shop, sizes };
  if (!shop && parcelSizes.some((parcel) => rateFor(rates, parcel).pricePerKm > 0)) return { error: "Pin the shop on the map so the distance can be measured." };
  return { rates };
}

export function isShippingRates(value: unknown): value is ShippingRates {
  return !("error" in validateShippingRates(value));
}
