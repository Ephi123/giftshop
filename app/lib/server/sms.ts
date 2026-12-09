type AfroMessageResponse = {
  acknowledge?: unknown;
  response?: {
    message_id?: unknown;
    status?: unknown;
  };
  error?: unknown;
};

export async function sendSms(phone: string, message: string): Promise<{ mocked: boolean }> {
  const provider = process.env.SMS_PROVIDER || "mock";
  if (provider === "mock") {
    // Development only: show what would have been sent.
    if (process.env.NODE_ENV !== "production") console.info(`[mesbo] SMS (mock) to ${phone}: ${message}`);
    return { mocked: true };
  }
  if (provider !== "afromessage") {
    throw new Error(`Unsupported SMS_PROVIDER "${provider}".`);
  }

  const endpoint = process.env.AFROMESSAGE_SEND_URL;
  const token = process.env.AFROMESSAGE_TOKEN;
  if (!endpoint || !token) {
    throw new Error("AFROMESSAGE_SEND_URL and AFROMESSAGE_TOKEN must be configured.");
  }
  const url = new URL(endpoint);
  if (url.protocol !== "https:") {
    throw new Error("AfroMessage must be configured with an HTTPS endpoint.");
  }
  const sender = process.env.AFROMESSAGE_SENDER?.trim();
  const identifierId = process.env.AFROMESSAGE_IDENTIFIER_ID?.trim();
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      to: phone,
      message,
      ...(sender ? { sender } : {}),
      ...(identifierId ? { from: identifierId } : {}),
    }),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`AfroMessage rejected the SMS request (HTTP ${response.status}).`);
  }
  const payload: unknown = await response.json();
  if (typeof payload !== "object" || payload === null) {
    throw new Error("AfroMessage returned an invalid response.");
  }
  const result = payload as AfroMessageResponse;
  if (
    result.acknowledge !== "success" ||
    (result.response?.status !== undefined && result.response.status !== "success")
  ) {
    throw new Error(
      typeof result.error === "string" ? `AfroMessage: ${result.error}` : "AfroMessage could not send the SMS.",
    );
  }
  return { mocked: false };
}
