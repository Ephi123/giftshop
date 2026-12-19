import { createHmac, timingSafeEqual } from "node:crypto";

// Payo (payment.et): customers in Ethiopia pay into Mesob's own accounts by telebirr or a bank
// transfer (CBE, Abyssinia and others) and Payo checks the receipt. Birr only, no cards.
//
// Payo's full API reference is behind its dashboard. What it shows publicly, and what this file
// follows: POST {base}/orders with the header x-api-key and { amount, description, callbackUrl }
// returns the order and its checkout link (https://checkout.payment.et/pay/ord_…). When the
// payment is approved Payo POSTs to callbackUrl { orderId, status: "APPROVED", amount, currency },
// signed in x-pygate-signature: "sha256=" + HMAC-SHA256 of the body with the project's key, and
// retries for 24 hours. Everything that may differ in the real API is read loosely here, and the
// base URL and the signing secret can be set in .env.local (PAYO_API_BASE, PAYO_WEBHOOK_SECRET).

export function payoConfigured(): boolean {
  return Boolean(process.env.PAYO_API_KEY?.trim());
}

function apiBase(): string {
  return (process.env.PAYO_API_BASE || "https://api.pygate.et/v1").replace(/\/+$/, "");
}

function headers(idempotencyKey?: string): Record<string, string> {
  const key = process.env.PAYO_API_KEY?.trim();
  if (!key) throw new Error("PAYO_API_KEY is not configured.");
  return {
    "x-api-key": key,
    "Content-Type": "application/json",
    Accept: "application/json",
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
  };
}

type Loose = Record<string, unknown>;
const asObject = (value: unknown): Loose => (typeof value === "object" && value !== null ? value as Loose : {});
/** Payo's answer, or its `data`/`order` inside it. */
const body = (value: unknown): Loose => {
  const top = asObject(value);
  return { ...top, ...asObject(top.data), ...asObject(asObject(top.data).order), ...asObject(top.order) };
};
const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

export type PayoOrder = { orderId: string; checkoutUrl: string };

/** Creates a Payo order in birr and returns its id and the page where the customer pays. */
export async function createPayoOrder(input: { reference: string; amount: number; description: string; callbackUrl: string; returnUrl: string }): Promise<PayoOrder> {
  const response = await fetch(`${apiBase()}/orders`, {
    method: "POST",
    headers: headers(input.reference),
    body: JSON.stringify({
      amount: Math.round(input.amount * 100) / 100,
      currency: "ETB",
      description: input.description.slice(0, 120),
      callbackUrl: input.callbackUrl,
      returnUrl: input.returnUrl,
      reference: input.reference,
    }),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const result = body(await response.json().catch(() => ({})));
  const orderId = text(result.orderId || result.id || result.order_id);
  const checkoutUrl = text(result.checkoutUrl || result.paymentUrl || result.payment_url || result.checkout_url || result.url || result.link)
    || (orderId ? `https://checkout.payment.et/pay/${encodeURIComponent(orderId)}` : "");
  if (!response.ok || !orderId || !/^https:\/\//.test(checkoutUrl)) {
    const message = text(result.message || result.error) || String(response.status);
    throw new Error(`Payo could not start the payment: ${message}`);
  }
  return { orderId, checkoutUrl };
}

export type PayoStatus = { status: "approved" | "pending" | "rejected"; amount: number; currency: string };

/** Payo's words for an order's state, in ours. */
export function payoStatus(value: unknown): PayoStatus["status"] {
  const word = text(value).toUpperCase();
  if (["APPROVED", "PAID", "COMPLETED", "SUCCESS", "SUCCEEDED"].includes(word)) return "approved";
  if (["REJECTED", "FAILED", "CANCELLED", "CANCELED", "EXPIRED", "DECLINED"].includes(word)) return "rejected";
  return "pending";
}

/** Reads a webhook or lookup answer. */
export function readPayoEvent(value: unknown): { orderId: string } & PayoStatus {
  const event = body(value);
  return {
    orderId: text(event.orderId || event.order_id || event.id),
    status: payoStatus(event.status || (text(event.event || event.type).toLowerCase() === "payment.approved" ? "APPROVED" : "")),
    amount: Number(event.amount),
    currency: text(event.currency || "ETB").toUpperCase(),
  };
}

/**
 * Asks Payo about an order. Payo doesn't say publicly whether it has such a lookup, so null
 * means "couldn't tell"; then only the signed webhook can mark the order paid.
 */
export async function lookupPayoOrder(orderId: string): Promise<PayoStatus | null> {
  try {
    const response = await fetch(`${apiBase()}/orders/${encodeURIComponent(orderId)}`, {
      headers: headers(),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const event = readPayoEvent(await response.json());
    if (event.orderId && event.orderId !== orderId) return null;
    return { status: event.status, amount: event.amount, currency: event.currency };
  } catch {
    return null;
  }
}

/** x-pygate-signature: "sha256=" + hex HMAC-SHA256 of the raw body (PAYO_WEBHOOK_SECRET, else the API key). */
export function payoSignatureOk(rawBody: string, requestHeaders: Headers): boolean {
  const secret = (process.env.PAYO_WEBHOOK_SECRET || process.env.PAYO_API_KEY || "").trim();
  const given = (requestHeaders.get("x-pygate-signature") || requestHeaders.get("x-payo-signature") || "").trim().replace(/^sha256=/i, "").toLowerCase();
  if (!secret || !/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
