// The epoxy QR keepsake: when a gift carries a message, Mesob sets its QR code in epoxy for the
// recipient. The charge goes by the order's price (products, packages and service, before any
// promo code), in up to 4 steps the admin sets; the last step has no limit.

export type KeepsakeTier = { upTo: number | null; fee: number };

export const keepsakeTierLimit = 4;

export const defaultKeepsakeTiers: KeepsakeTier[] = [
  { upTo: 1000, fee: 150 }, { upTo: 3000, fee: 250 }, { upTo: 7000, fee: 350 }, { upTo: null, fee: 500 },
];

/** The keepsake's charge for an order of this price. */
export function keepsakeFee(total: number, tiers: KeepsakeTier[]) {
  const tier = tiers.find((step) => step.upTo === null || total <= step.upTo) ?? tiers[tiers.length - 1];
  return tier ? tier.fee : 0;
}

/** The steps the admin saves: 1 to 4, limits rising, the last without a limit. */
export function checkKeepsakeTiers(value: unknown): KeepsakeTier[] | { error: string } {
  if (!Array.isArray(value) || value.length < 1 || value.length > keepsakeTierLimit) return { error: `Set 1 to ${keepsakeTierLimit} price steps.` };
  const birr = (raw: unknown, min: number) => {
    const number = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
    return typeof number === "number" && Number.isFinite(number) && number >= min && number <= 10_000_000 ? Math.round(number * 100) / 100 : null;
  };
  const tiers: KeepsakeTier[] = [];
  for (const [index, raw] of value.entries()) {
    const step = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const fee = birr(step.fee, 0);
    if (fee === null) return { error: "Each charge must be 0 birr or more." };
    const last = index === value.length - 1;
    const upTo = last ? null : birr(step.upTo, 1);
    if (!last && upTo === null) return { error: "Each price step except the last needs a price limit." };
    if (upTo !== null && tiers.length && upTo <= (tiers[tiers.length - 1].upTo ?? 0)) return { error: "Each price limit must be higher than the one before." };
    tiers.push({ upTo, fee });
  }
  return tiers;
}

