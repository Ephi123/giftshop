// Asking Google Gemini for a JSON answer, shared by the song and the gift suggestions.
// Callers keep their own built-in way to answer for when this throws.

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

// The customer is waiting on this, so the whole Gemini step, retry included, gets
// 10 seconds.
const DEADLINE_MS = 10_000;

type Question = {
  /** What Gemini is and must do. Anything from customers belongs in data, never here. */
  instructions: string;
  data: unknown;
  /** The shape of the answer, in Gemini's schema format. */
  schema: object;
  maxOutputTokens: number;
  /** A photo or PDF for Gemini to look at, sent with the data. */
  file?: { mimeType: string; base64: string };
  /** How long the whole step may take; 10 s unless nobody is waiting on it. */
  deadlineMs?: number;
};

export function askGemini<T>(question: Question): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    const limit = question.deadlineMs ?? DEADLINE_MS;
    timer = setTimeout(() => reject(new Error(`Gemini took longer than ${limit / 1000} s`)), limit);
  });
  return Promise.race([askWithRetry<T>(question), deadline]).finally(() => clearTimeout(timer));
}

// Google answers 503 when the model is busy; one quick second try often gets through.
async function askWithRetry<T>(question: Question): Promise<T> {
  try {
    return await ask<T>(question);
  } catch (error) {
    if (!(error instanceof Error && / answered 503/.test(error.message))) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600));
    return ask<T>(question);
  }
}

async function ask<T>({ instructions, data, schema, maxOutputTokens, file, deadlineMs }: Question): Promise<T> {
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-flash-lite-latest";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY!.trim() },
    signal: AbortSignal.timeout(deadlineMs ? deadlineMs - 2_000 : 8_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: "user", parts: [
        { text: JSON.stringify(data) },
        ...(file ? [{ inlineData: { mimeType: file.mimeType, data: file.base64 } }] : []),
      ] }],
      generationConfig: { temperature: 0.4, maxOutputTokens, responseMimeType: "application/json", responseSchema: schema },
    }),
  });
  if (!response.ok) {
    // Google's own error text (never what the customer wrote), so the log says why.
    const detail = await response.json().then((body: { error?: { message?: string } }) => body.error?.message || "", () => "");
    throw new Error(`Gemini (${model}) answered ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  const result = await response.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return JSON.parse(result.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "") as T;
}

/** One line of Gemini's text, safe to show. */
export const cleanLine = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 200) : "");

const WINDOW_MS = 10 * 60_000;
const PER_PERSON = 8;
const globalForLimits = globalThis as typeof globalThis & { mesboAiUse?: Map<string, number[]> };
const aiUse = globalForLimits.mesboAiUse ?? (globalForLimits.mesboAiUse = new Map<string, number[]>());

/**
 * Counts a request to Gemini: 8 per person in 10 minutes for each feature, and `everyone`
 * for all together where people needn't sign in. False: use the built-in answer instead.
 */
export function mayUseAi(feature: string, person: string, everyone = Infinity): boolean {
  const now = Date.now();
  if (aiUse.size > 5000) for (const [key, times] of aiUse) if (now - times[times.length - 1] >= WINDOW_MS) aiUse.delete(key);
  const recent = (key: string) => (aiUse.get(key) || []).filter((at) => now - at < WINDOW_MS);
  const own = recent(`${feature}:${person}`);
  const all = recent(feature);
  if (own.length >= PER_PERSON || all.length >= everyone) return false;
  aiUse.set(`${feature}:${person}`, [...own, now]);
  if (everyone !== Infinity) aiUse.set(feature, [...all, now]);
  return true;
}
