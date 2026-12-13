import { NextResponse } from "next/server";
import { auth } from "../../../auth";
import { readGiftAnswers } from "../../lib/giftFinder";
import { ensureSchema } from "../../lib/server/db";
import { geminiConfigured, mayUseAi } from "../../lib/server/gemini";
import { suggestGifts } from "../../lib/server/giftFinder";

// GET: whether suggestions use Google Gemini, so the page can say the answers are sent to
// Google. POST { answers, exclude }: gifts for the person described. Open to everyone, as
// the shop is; answers aren't saved. Gemini has a limit per person and one for everyone,
// after which the built-in matching answers.

const AI_FOR_EVERYONE = 120;
const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  return NextResponse.json({ ai: geminiConfigured() }, noStore);
}

export async function POST(request: Request) {
  let input: { answers?: unknown; exclude?: unknown } | null;
  try {
    input = await request.json() as typeof input;
  } catch {
    return NextResponse.json({ error: "Send the answers as JSON." }, { status: 400 });
  }
  const exclude = Array.isArray(input?.exclude) ? input.exclude.filter((id): id is string => typeof id === "string").slice(0, 200) : [];
  try {
    await ensureSchema();
    const session = await auth();
    const person = session?.user?.id || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "visitor";
    const suggestions = await suggestGifts(readGiftAnswers(input?.answers), exclude, () => geminiConfigured() && mayUseAi("gifts", person, AI_FOR_EVERYONE));
    return NextResponse.json(suggestions, noStore);
  } catch (error) {
    console.error("[mesbo] Gift suggestions failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Gift suggestions aren't available right now." }, { status: 500 });
  }
}
