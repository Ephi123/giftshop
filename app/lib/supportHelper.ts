// The Help page's Gemini helper: answers easy questions from Mesob's own facts and the
// customer's recent orders, and says when only the support team can help.

export const helperLimits = { question: { min: 3, max: 500 }, turns: 3 } as const;

export type HelperTurn = { question: string; answer: string };

export type HelperAnswer = {
  answer: string;
  /** True when a person must look at it (refunds, problems, anything the facts don't cover). */
  needsTeam: boolean;
  /** A short subject for the message to the team, in the customer's language. */
  subject: string;
};

export type HelperResult =
  | { ai: false }
  | { ai: true; busy: true }
  | ({ ai: true; busy?: false } & HelperAnswer);

/** The question and up to 3 earlier turns, trimmed; null when the question is too short or long. */
export function checkHelperQuestion(value: unknown): { question: string; history: HelperTurn[] } | null {
  const input = value as { question?: unknown; history?: unknown } | null;
  const question = typeof input?.question === "string" ? input.question.replace(/\s+/g, " ").trim() : "";
  if (question.length < helperLimits.question.min || question.length > helperLimits.question.max) return null;
  const history = (Array.isArray(input?.history) ? input.history : [])
    .filter((turn): turn is HelperTurn => typeof turn?.question === "string" && typeof turn?.answer === "string")
    .slice(-helperLimits.turns)
    .map((turn) => ({ question: turn.question.slice(0, helperLimits.question.max), answer: turn.answer.slice(0, 1200) }));
  return { question, history };
}
