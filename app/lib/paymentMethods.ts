import type { Pricing } from "./money";

// How customers pay. In Ethiopia: Payo (telebirr or a bank transfer, no fee) is the default, and
// Chapa (more wallets and cards) can be chosen, with its transaction fee added. Abroad: Chapa in
// US dollars. Where a customer is comes from the visitor's country (lib/server/pricing.ts).

export type PaymentMethod = "payo" | "chapa";

export const paymentMethodNames: Record<PaymentMethod, string> = { payo: "Payo", chapa: "Chapa" };

export const isPaymentMethod = (value: unknown): value is PaymentMethod => value === "payo" || value === "chapa";

/** Customers in Ethiopia (or wherever we can't tell) pay in birr and may use Payo. */
export function isLocalBuyer(pricing: Pick<Pricing, "currency" | "country">): boolean {
  return pricing.currency === "ETB" && (!pricing.country || pricing.country === "ET");
}

/** The ways this customer can pay, the first being the default. */
export function paymentMethodsFor(local: boolean, connected: { payo: boolean; chapa: boolean }): PaymentMethod[] {
  return local
    ? (["payo", "chapa"] as const).filter((method) => connected[method])
    : connected.chapa ? ["chapa"] : [];
}

/** The most Mesob lets Chapa's fee be. */
export const chapaFeeLimit = 10;

/** Chapa's fee in birr on a local order, added to what the customer pays. Nothing on Payo or abroad. */
export function paymentFee(totalEtb: number, method: PaymentMethod | null, local: boolean, chapaFeePercent: number): number {
  if (method !== "chapa" || !local || !(chapaFeePercent > 0)) return 0;
  return Math.round(totalEtb * chapaFeePercent) / 100;
}

export function checkChapaFee(value: unknown): { percent: number } | { error: string } {
  const percent = Number(typeof value === "object" && value !== null ? (value as { percent?: unknown }).percent : NaN);
  if (!Number.isFinite(percent) || percent < 0 || percent > chapaFeeLimit || Math.abs(Math.round(percent * 100) - percent * 100) > 1e-9) {
    return { error: `Enter Chapa's fee as a percent from 0 to ${chapaFeeLimit}, with at most two decimals.` };
  }
  return { percent };
}
