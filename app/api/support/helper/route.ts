import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { geminiConfigured, mayUseAi } from "../../../lib/server/gemini";
import { pricingFor } from "../../../lib/server/pricing";
import { answerHelperQuestion } from "../../../lib/server/supportHelper";
import { checkHelperQuestion } from "../../../lib/supportHelper";

// The Help page's Gemini helper. GET: whether it is on. POST { question, history?, lang }:
// its answer, whether the support team is needed, and a subject for that message.
// 8 questions a person in 10 minutes, 300 for everyone. Nothing is saved.

const AI_FOR_EVERYONE = 300;
const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  return NextResponse.json({ ai: geminiConfigured() }, noStore);
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  if (!geminiConfigured()) return NextResponse.json({ ai: false }, noStore);
  const body = await request.json().catch(() => null) as { lang?: unknown } | null;
  const checked = checkHelperQuestion(body);
  if (!checked) return NextResponse.json({ error: "Write your question in a few words." }, { status: 400 });
  if (!mayUseAi("support-helper", access.session.user.id, AI_FOR_EVERYONE)) return NextResponse.json({ ai: true, busy: true }, noStore);
  try {
    await ensureSchema();
    const pricing = await pricingFor(request.headers);
    const answer = await answerHelperQuestion(access.session.user.id, checked.question, checked.history, body?.lang === "am" ? "am" : "en", pricing);
    return NextResponse.json({ ai: true, ...answer }, noStore);
  } catch (error) {
    console.error("[mesbo] Support helper failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ai: true, busy: true }, noStore);
  }
}
