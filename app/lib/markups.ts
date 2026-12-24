// Mesob's extra on owners' prices: one percent on shop owners' products, one on service owners'
// services, set in Admin → Charges & shipping. Customers see prices with it included; owners get
// their own price.

export type Markups = { shopPercent: number; servicePercent: number };

export const markupLimit = 50;

/** An owner's price as customers see it. */
export function withMarkup(ownerPrice: number, percent: number): number {
  return Math.round(ownerPrice * (1 + percent / 100) * 100) / 100;
}

export function checkMarkups(value: unknown): Markups | { error: string } {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const read = (key: string) => (typeof input[key] === "string" && input[key] !== "" ? Number(input[key]) : input[key]);
  const shopPercent = read("shopPercent");
  const servicePercent = read("servicePercent");
  for (const [name, percent] of [["shop products", shopPercent], ["services", servicePercent]] as const) {
    if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > markupLimit) {
      return { error: `Mesob's percent on ${name} must be from 0 to ${markupLimit}.` };
    }
    if (Math.round(percent * 100) !== percent * 100) return { error: "Use at most two decimals in a percent." };
  }
  return { shopPercent: shopPercent as number, servicePercent: servicePercent as number };
}
