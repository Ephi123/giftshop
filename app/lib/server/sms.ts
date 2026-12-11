import { toE164Phone } from "../validation";

type AfroMessageResponse = {
  acknowledge?: unknown;
  response?: {
    message_id?: unknown;
    status?: unknown;
    message?: unknown;
    errors?: unknown;
    error?: unknown;
  };
  error?: unknown;
  message?: unknown;
};

const SEND_TIMEOUT_MS = 15_000;

/** Picks the most useful error text out of an AfroMessage reply. */
function afroMessageError(result: AfroMessageResponse | null): string | null {
  if (!result) return null;
  const candidates: unknown[] = [
    result.error,
    result.response?.errors,
    result.response?.error,
    result.response?.message,
    result.message,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    if (Array.isArray(candidate)) {
      const parts = candidate.filter((part): part is string => typeof part === "string" && part.trim() !== "");
      if (parts.length) return parts.join(" ");
    }
  }
  return null;
}

function maskPhone(phone: string): string {
  return phone.length > 4 ? `${phone.slice(0, -4).replace(/\d/g, "•")}${phone.slice(-4)}` : "••••";
}

export async function sendSms(phone: string, message: string): Promise<{ mocked: boolean; messageId?: string }> {
  try {
    return await deliverSms(phone, message);
  } catch (error) {
    // Most callers carry on when an SMS fails, so log it here where it can be seen.
    console.error(`[mesbo] SMS to ${maskPhone(phone)} failed:`, error instanceof Error ? error.message : error);
    throw error;
  }
}

async function deliverSms(phone: string, message: string): Promise<{ mocked: boolean; messageId?: string }> {
  const provider = (process.env.SMS_PROVIDER || "mock").trim().toLowerCase();
  if (provider === "mock") {
    // Development only: show what would have been sent.
    if (process.env.NODE_ENV !== "production") console.info(`[mesbo] SMS (mock) to ${phone}: ${message}`);
    return { mocked: true };
  }
  if (provider !== "afromessage") {
    throw new Error(`Unsupported SMS_PROVIDER "${provider}".`);
  }

  const endpoint = process.env.AFROMESSAGE_SEND_URL?.trim() || "https://api.afromessage.com/api/send";
  const token = process.env.AFROMESSAGE_TOKEN?.trim();
  if (!token) {
    throw new Error("AFROMESSAGE_TOKEN must be configured to send SMS.");
  }
  const url = new URL(endpoint);
  if (url.protocol !== "https:") {
    throw new Error("AfroMessage must be configured with an HTTPS endpoint.");
  }
  const to = toE164Phone(phone);
  if (!to) {
    throw new Error("The phone number can't receive SMS.");
  }

  // "sender" is the approved sender name; "from" is the identifier (short code) id.
  // Leave either empty to use the account's default.
  const sender = process.env.AFROMESSAGE_SENDER?.trim();
  const identifierId = process.env.AFROMESSAGE_IDENTIFIER_ID?.trim();
  const callback = process.env.AFROMESSAGE_CALLBACK_URL?.trim();

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to,
        message,
        ...(identifierId ? { from: identifierId } : {}),
        ...(sender ? { sender } : {}),
        ...(callback ? { callback } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "could not be reached";
    throw new Error(`AfroMessage ${reason}.`);
  }

  let result: AfroMessageResponse | null = null;
  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null) result = payload as AfroMessageResponse;
  } catch {
    // Not JSON: handled below.
  }

  if (!response.ok) {
    const detail = afroMessageError(result);
    const hint = response.status === 401 || response.status === 403 ? " Check AFROMESSAGE_TOKEN and the account balance." : "";
    throw new Error(`AfroMessage rejected the SMS (HTTP ${response.status})${detail ? `: ${detail}` : "."}${hint}`);
  }
  if (!result) {
    throw new Error("AfroMessage returned an invalid response.");
  }
  // AfroMessage reports failures with HTTP 200 and acknowledge "error"; only "success" means it was accepted.
  if (result.acknowledge !== "success") {
    const detail = afroMessageError(result);
    throw new Error(detail ? `AfroMessage: ${detail}` : "AfroMessage could not send the SMS.");
  }
  const messageId = result.response?.message_id;
  return { mocked: false, ...(messageId !== undefined && messageId !== null ? { messageId: String(messageId) } : {}) };
}
