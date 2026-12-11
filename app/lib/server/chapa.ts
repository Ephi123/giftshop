import { createHmac, timingSafeEqual } from "node:crypto";

// Chapa hosted checkout: https://developer.chapa.co/docs/accept-payments
// We create a transaction, send the buyer to Chapa's checkout page, and only
// trust a payment after asking Chapa's verify endpoint about it.

/** Chapa refuses payments under 1, in birr and in US dollars. */
export const chapaMinimum = 1;

export function chapaConfigured(): boolean {
  return Boolean(process.env.CHAPA_SECRET_KEY?.trim());
}

function apiBase(): string {
  return (process.env.CHAPA_API_BASE || "https://api.chapa.co/v1").replace(/\/+$/, "");
}

function authHeaders(): Record<string, string> {
  const key = process.env.CHAPA_SECRET_KEY?.trim();
  if (!key) throw new Error("CHAPA_SECRET_KEY is not configured.");
  return { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" };
}

// Chapa only accepts letters, numbers, hyphens, underscores, spaces and dots
// in the checkout title/description.
function chapaText(value: string, max: number): string {
  return value.replace(/[^A-Za-z0-9 ._-]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export type ChapaInitialize = {
  txRef: string;
  amount: number;
  currency: "ETB" | "USD";
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  callbackUrl: string;
  returnUrl: string;
  orderNumber: string;
};

export async function initializeChapa(input: ChapaInitialize): Promise<string> {
  const localPhone = input.phone?.replace(/^\+251/, "0");
  const body: Record<string, unknown> = {
    amount: input.amount.toFixed(2),
    currency: input.currency,
    tx_ref: input.txRef,
    first_name: chapaText(input.firstName, 50) || "Mesbo",
    last_name: chapaText(input.lastName, 50) || "Customer",
    callback_url: input.callbackUrl,
    return_url: input.returnUrl,
    customization: { title: "Mesbo Gifts", description: chapaText(`Payment for order ${input.orderNumber}`, 50) },
    meta: { order_number: input.orderNumber },
  };
  if (input.email) body.email = input.email;
  if (localPhone && /^0[79]\d{8}$/.test(localPhone)) body.phone_number = localPhone;

  const response = await fetch(`${apiBase()}/transaction/initialize`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({})) as { status?: string; message?: unknown; data?: { checkout_url?: string } };
  const url = result.data?.checkout_url;
  if (!response.ok || result.status !== "success" || typeof url !== "string" || !/^https?:\/\//.test(url)) {
    const message = typeof result.message === "string" ? result.message : JSON.stringify(result.message || response.status);
    throw new Error(`Chapa could not start the payment: ${message}`);
  }
  return url;
}

export type ChapaVerification = {
  status: string;
  amount: number;
  currency: string;
  txRef: string;
  reference: string | null;
};

/** Asks Chapa what really happened to a transaction. Returns null if Chapa doesn't know it. */
export async function verifyChapa(txRef: string): Promise<ChapaVerification | null> {
  const response = await fetch(`${apiBase()}/transaction/verify/${encodeURIComponent(txRef)}`, {
    headers: authHeaders(),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({})) as {
    status?: string;
    data?: { status?: string; amount?: number | string; currency?: string; tx_ref?: string; reference?: string } | null;
  };
  if (response.status === 404 || !result.data) return null;
  if (!response.ok) throw new Error(`Chapa verify answered ${response.status}`);
  return {
    status: String(result.data.status || "").toLowerCase(),
    amount: Number(result.data.amount),
    currency: String(result.data.currency || "").toUpperCase(),
    txRef: String(result.data.tx_ref || ""),
    reference: result.data.reference ? String(result.data.reference) : null,
  };
}

/**
 * Webhook signature check. Chapa signs with the webhook secret set in the
 * dashboard: `x-chapa-signature` is an HMAC-SHA256 of the body, and the older
 * `chapa-signature` is an HMAC-SHA256 of the secret itself. Either passes.
 * The webhook only triggers a verify call, so a forged one can't mark an
 * order paid anyway.
 */
export function chapaWebhookSignatureOk(rawBody: string, headers: Headers): boolean {
  const secret = process.env.CHAPA_WEBHOOK_SECRET?.trim();
  if (!secret) return true;
  const candidates = [headers.get("x-chapa-signature"), headers.get("chapa-signature")].filter(Boolean) as string[];
  const expected = [
    createHmac("sha256", secret).update(rawBody).digest("hex"),
    createHmac("sha256", secret).update(secret).digest("hex"),
  ];
  return candidates.some((candidate) => expected.some((value) => {
    const a = Buffer.from(candidate.trim().toLowerCase());
    const b = Buffer.from(value);
    return a.length === b.length && timingSafeEqual(a, b);
  }));
}
