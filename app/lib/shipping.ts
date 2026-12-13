import { distanceMeters } from "./server/tracking";

// Shipping fee: an initial price plus a price per kilometre from the shop to the
// delivery pin, both in birr and set in Admin → Shipping. The checkout shows the fee
// with the same function the server charges with, so the two always agree.

export type ShippingPoint = { latitude: number; longitude: number };

export type ShippingRates = {
  /** Charged on every order, whatever the distance (birr). */
  initialPrice: number;
  /** Added for each kilometre (birr). */
  pricePerKm: number;
  /** Where deliveries start. Needed when pricePerKm is above 0. */
  shop: ShippingPoint | null;
};

export type ShippingQuote = { fee: number; km: number | null };

export const noShipping: ShippingRates = { initialPrice: 0, pricePerKm: 0, shop: null };
export const shippingLimits = { initialPrice: 100_000, pricePerKm: 10_000 };

/** The distance matters, so the customer has to pin the delivery spot. */
export const shippingNeedsPin = (rates: ShippingRates) => rates.pricePerKm > 0 && rates.shop !== null;

/** Straight-line distance in km, to one decimal (the number the customer sees). */
export function shippingKm(from: ShippingPoint, to: ShippingPoint): number {
  return Math.round(distanceMeters(from, to) / 100) / 10;
}

export function feeForKm(rates: Pick<ShippingRates, "initialPrice" | "pricePerKm">, km: number): number {
  return Math.round((rates.initialPrice + rates.pricePerKm * km) * 100) / 100;
}

/** The fee for a delivery spot, or null while a pin is still needed to work it out. */
export function quoteShipping(rates: ShippingRates, to: ShippingPoint | null): ShippingQuote | null {
  if (!shippingNeedsPin(rates)) return { fee: feeForKm(rates, 0), km: null };
  if (!to || !rates.shop) return null;
  const km = shippingKm(rates.shop, to);
  return { fee: feeForKm(rates, km), km };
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
  const rates = { initialPrice: cents(record.initialPrice), pricePerKm: cents(record.pricePerKm), shop };
  if (rates.pricePerKm > 0 && !shop) return { error: "Pin the shop on the map so the distance can be measured." };
  return { rates };
}

export function isShippingRates(value: unknown): value is ShippingRates {
  return !("error" in validateShippingRates(value));
}
