// The spend discount: spend at least an amount in one order and Mesob takes a percent off.
// The admin sets up to 4 steps (Admin → Charges & shipping), e.g. from 2,000 birr 5% off,
// from 5,000 birr 10% off. It counts on the products, packages and service in the order,
// after any promo code; shipping, the keepsake, rides and fees are not counted. Mesob gives
// it: shop and service owners still get their own price.

export type SpendStep = { from: number; percent: number };
export type SpendDiscount = { active: boolean; steps: SpendStep[] };

export const spendStepLimit = 4;

export const defaultSpendDiscount: SpendDiscount = {
  active: false,
  steps: [{ from: 2000, percent: 5 }, { from: 5000, percent: 10 }],
};

const round = (value: number) => Math.round(value * 100) / 100;

/** The step an order of this amount reaches, if any. */
export function spendStepFor(amount: number, settings: SpendDiscount | null): SpendStep | null {
  if (!settings?.active || !(amount > 0)) return null;
  let reached: SpendStep | null = null;
  for (const step of settings.steps) if (amount >= step.from) reached = step;
  return reached;
}

/** What the spend discount takes off an order of this amount (birr). */
export function spendDiscountFor(amount: number, settings: SpendDiscount | null) {
  const step = spendStepFor(amount, settings);
  return step ? round((amount * step.percent) / 100) : 0;
}

/** The next step up, and how much more to spend to reach it, for a nudge in the bag. */
export function nextSpendStep(amount: number, settings: SpendDiscount | null): { step: SpendStep; more: number } | null {
  if (!settings?.active) return null;
  const step = settings.steps.find((candidate) => candidate.from > amount);
  return step ? { step, more: round(step.from - amount) } : null;
}

/** What the admin saves: 1 to 4 steps, amounts and percents rising, percents 1 to 90. */
export function checkSpendDiscount(value: unknown): SpendDiscount | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof raw.active !== "boolean") return { error: "Say whether the spend discount is on." };
  if (!Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > spendStepLimit) return { error: `Set 1 to ${spendStepLimit} steps.` };
  const number = (input: unknown) => {
    const parsed = typeof input === "string" && input.trim() !== "" ? Number(input) : input;
    return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
  };
  const steps: SpendStep[] = [];
  for (const entry of raw.steps) {
    const step = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    const from = number(step.from);
    const percent = number(step.percent);
    if (from === null || from < 1 || from > 10_000_000) return { error: "Each step needs an amount of 1 birr or more." };
    if (percent === null || percent < 1 || percent > 90) return { error: "Each percent must be from 1 to 90." };
    const last = steps[steps.length - 1];
    if (last && from <= last.from) return { error: "Each amount must be higher than the one before." };
    if (last && percent <= last.percent) return { error: "Each percent must be higher than the one before." };
    steps.push({ from: round(from), percent: round(percent) });
  }
  return { active: raw.active, steps };
}
