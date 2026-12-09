// Prices are stored in Ethiopian Birr. Buyers in Ethiopia pay in ETB; buyers
// abroad see and pay the USD equivalent at the National Bank of Ethiopia rate.

export type Currency = "ETB" | "USD";

export type Pricing = {
  currency: Currency;
  /** Two-letter country the buyer was detected in, or null if unknown. */
  country: string | null;
  /** Birr per US dollar used for conversion (null when paying in ETB). */
  etbPerUsd: number | null;
  /** NBE publication date of that rate (YYYY-MM-DD). */
  rateDate: string | null;
  /** Which NBE rate is used: buying, selling or weighted_average. */
  rateType: string | null;
  /** True when the buyer is abroad but no USD rate could be loaded, so ETB is used. */
  rateUnavailable?: boolean;
};

export const birrPricing: Pricing = { currency: "ETB", country: "ET", etbPerUsd: null, rateDate: null, rateType: null };

/** Converts a birr amount to the buyer's currency, rounded up to the cent for USD. */
export function convertFromEtb(amountEtb: number, pricing: Pick<Pricing, "currency" | "etbPerUsd">): number {
  const etb = Number.isFinite(amountEtb) ? amountEtb : 0;
  if (pricing.currency === "USD" && pricing.etbPerUsd && pricing.etbPerUsd > 0) {
    return Math.ceil((etb / pricing.etbPerUsd) * 100 - 1e-9) / 100;
  }
  return Math.round(etb * 100) / 100;
}

const formatters = new Map<string, Intl.NumberFormat>();
export function formatMoney(amount: number, currency: Currency | string): string {
  const code = currency === "USD" ? "USD" : "ETB";
  let formatter = formatters.get(code);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: 2 });
    formatters.set(code, formatter);
  }
  return formatter.format(Number.isFinite(amount) ? amount : 0);
}

/** Formats a birr price for the buyer: "ETB 2,500.00" or "$15.49". */
export function formatForBuyer(amountEtb: number, pricing: Pricing): string {
  return formatMoney(convertFromEtb(amountEtb, pricing), pricing.currency);
}
