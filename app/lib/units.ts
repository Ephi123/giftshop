// How a product is sold. Counted units (piece, pair, box, dozen, bunch, set) are bought in whole
// numbers. Measured units are bought in steps the seller chooses: kg (250 g, 500 g, 1 kg),
// 100 g for spices and coffee (50 g or 100 g), litre (250 ml, 500 ml, 1 L) and metre (0.5 m or 1 m).
// The price is per one unit (per kg, per 100 g, per litre, per metre, per pair…); a line costs
// price × quantity, rounded to the cent. Quantities of "g" count blocks of 100 g.

export const countedUnits = ["piece", "pair", "box", "dozen", "bunch", "set"] as const;
export const measuredUnits = ["kg", "g", "l", "m"] as const;
export const saleUnits = [...countedUnits, ...measuredUnits] as const;
export type SaleUnit = (typeof saleUnits)[number];
export type MeasuredUnit = (typeof measuredUnits)[number];

export const isSaleUnit = (value: unknown): value is SaleUnit => saleUnits.includes(value as SaleUnit);

/** The steps a seller can choose for each measured unit. */
export const unitSteps: Record<MeasuredUnit, readonly number[]> = { kg: [0.25, 0.5, 1], g: [0.5, 1], l: [0.25, 0.5, 1], m: [0.5, 1] };
/** Kept for older callers: the kilogram's steps. */
export const kgSteps = unitSteps.kg;

/** What the seller picks in the product form, with an example. */
export const unitNames: Record<SaleUnit, string> = {
  piece: "Piece", pair: "Pair", box: "Box", dozen: "Dozen", bunch: "Bunch", set: "Set",
  kg: "Kilogram", g: "100 grams", l: "Litre", m: "Metre",
};
export const unitExamples: Record<SaleUnit, string> = {
  piece: "a cake, a watch", pair: "shoes, earrings", box: "chocolates, biscuits", dozen: "roses, eggs", bunch: "flowers, bananas", set: "a coffee set, cups",
  kg: "tef, shiro, berbere", g: "spices, coffee beans", l: "honey, oil, tej, perfume", m: "fabric, netela, ribbon",
};
/** Shown after a price: "per kg". Empty for pieces. */
export const unitPriceLabels: Record<SaleUnit, string> = {
  piece: "", pair: "per pair", box: "per box", dozen: "per dozen", bunch: "per bunch", set: "per set",
  kg: "per kg", g: "per 100 g", l: "per litre", m: "per metre",
};

type Sold = { saleUnit?: SaleUnit | string; unitStep?: number };

const unitOf = (product: Sold | undefined | null): SaleUnit => (isSaleUnit(product?.saleUnit) ? product.saleUnit : "piece");
const isMeasured = (unit: SaleUnit): unit is MeasuredUnit => (measuredUnits as readonly string[]).includes(unit);

/** Bought by an amount (kg, g, litre, metre) rather than in whole numbers. */
export function soldByAmount(product: Sold | undefined | null): boolean {
  return isMeasured(unitOf(product));
}

/** "per kg", "per pair"…, or "" for pieces: put it through t() to show it. */
export function priceUnitLabel(product: Sold | undefined | null): string {
  return unitPriceLabels[unitOf(product)];
}

/** Whether a step is allowed for a unit (counted units: only 1). */
export function isUnitStep(unit: SaleUnit, step: unknown): boolean {
  return isMeasured(unit) ? unitSteps[unit].includes(step as number) : step === 1;
}

/** The smallest amount, and the step, a customer can buy: 1, or the product's step. */
export function quantityStep(product: Sold | undefined | null): number {
  const unit = unitOf(product);
  if (!isMeasured(unit)) return 1;
  const step = Number(product?.unitStep);
  return unitSteps[unit].includes(step) ? step : 1;
}

/** Rounds amounts to three decimals (grams, millilitres), so 0.1 + 0.2 style errors never reach a check. */
export function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Whether a quantity is allowed: positive, whole numbers, or a multiple of the product's step. */
export function isValidQuantity(quantity: unknown, product?: Sold | null): quantity is number {
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) return false;
  const step = quantityStep(product);
  const steps = quantity / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/** Any stored quantity: positive, at most 3 decimals. */
export function isStoredQuantity(quantity: unknown): quantity is number {
  return typeof quantity === "number" && Number.isFinite(quantity) && quantity > 0 && Math.abs(quantity * 1000 - Math.round(quantity * 1000)) < 1e-6;
}

/** price × quantity, to the cent. */
export function lineTotal(price: number, quantity: number): number {
  return Math.round(price * quantity * 100) / 100;
}

const amount = (value: number) => String(Number(roundQuantity(value).toFixed(3)));

/** "2.5 kg", "500 g", "750 ml", "1.5 L", "2 m", or the number for counted units. */
export function formatQuantity(quantity: number, unit: SaleUnit | string | undefined): string {
  switch (unit) {
    case "kg": return quantity < 1 ? `${Math.round(quantity * 1000)} g` : `${amount(quantity)} kg`;
    case "g": return quantity >= 10 ? `${amount(quantity / 10)} kg` : `${Math.round(quantity * 100)} g`;
    case "l": return quantity < 1 ? `${Math.round(quantity * 1000)} ml` : `${amount(quantity)} L`;
    case "m": return `${amount(quantity)} m`;
    default: return String(quantity);
  }
}

/** For the product form: what the stock is counted in. */
export const stockUnitLabels: Record<SaleUnit, string> = {
  piece: "pieces", pair: "pairs", box: "boxes", dozen: "dozens", bunch: "bunches", set: "sets",
  kg: "kg", g: "× 100 g", l: "litres", m: "metres",
};

/** A unit read from the database or a request ("piece" when unknown). */
export const asSaleUnit = (value: unknown): SaleUnit => (isSaleUnit(value) ? value : "piece");

/** { unit } for anything but pieces, as order lines and package contents carry it. */
export const unitField = (value: unknown): { unit?: SaleUnit } => (isSaleUnit(value) && value !== "piece" ? { unit: value } : {});

/** Amounts offered with one tap on the product page. */
export const amountPresets: Record<MeasuredUnit, readonly number[]> = {
  kg: [0.25, 0.5, 1, 2, 5, 10, 25], g: [0.5, 1, 2.5, 5, 10], l: [0.25, 0.5, 1, 2, 5, 10], m: [0.5, 1, 2, 3, 5, 10],
};

/** The presets for a product, or none for counted units. */
export function presetsFor(product: Sold | undefined | null): readonly number[] {
  const unit = unitOf(product);
  return isMeasured(unit) ? amountPresets[unit] : [];
}
