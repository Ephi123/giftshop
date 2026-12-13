// Products sold by weight (tef, shiro, berbere…): the admin sets a price per kg and
// the step customers buy in (250 g, 500 g or 1 kg). Quantities are then kilograms
// (e.g. 2.5) and a line costs price × kg, rounded to the cent. Everything else is
// sold by the piece, in whole numbers.

export type SaleUnit = "piece" | "kg";

/** The steps an admin can choose for products sold by the kilogram. */
export const kgSteps = [0.25, 0.5, 1] as const;

type Sold = { saleUnit?: SaleUnit; unitStep?: number };

export function soldByKg(product: Sold | undefined | null): boolean {
  return product?.saleUnit === "kg";
}

/** The smallest amount, and the step, a customer can buy: 1 piece, or the product's kg step. */
export function quantityStep(product: Sold | undefined | null): number {
  if (!soldByKg(product)) return 1;
  const step = Number(product?.unitStep);
  return (kgSteps as readonly number[]).includes(step) ? step : 1;
}

/** Rounds kilograms to the gram, so 0.1 + 0.2 style errors never reach a check. */
export function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Whether a quantity is allowed: positive, whole pieces, or a multiple of the kg step. */
export function isValidQuantity(quantity: unknown, product?: Sold | null): quantity is number {
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) return false;
  const step = quantityStep(product);
  const steps = quantity / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/** Any stored quantity: positive, at most 3 decimals (grams). */
export function isStoredQuantity(quantity: unknown): quantity is number {
  return typeof quantity === "number" && Number.isFinite(quantity) && quantity > 0 && Math.abs(quantity * 1000 - Math.round(quantity * 1000)) < 1e-6;
}

/** price × quantity, to the cent. */
export function lineTotal(price: number, quantity: number): number {
  return Math.round(price * quantity * 100) / 100;
}

/** "2.5 kg", "500 g", or "2" for pieces. */
export function formatQuantity(quantity: number, unit: SaleUnit | undefined): string {
  if (unit !== "kg") return String(quantity);
  if (quantity < 1) return `${Math.round(quantity * 1000)} g`;
  return `${Number(roundQuantity(quantity).toFixed(3))} kg`;
}

/** Shown after a kg price: "/ kg". */
export const perKg = "/ kg";
