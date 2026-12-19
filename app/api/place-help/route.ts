import { NextResponse } from "next/server";
import { auth } from "../../../auth";
import { placeTextLimits } from "../../lib/placeHelp";
import { ensureSchema } from "../../lib/server/db";
import { loadDeliveryCities } from "../../lib/server/deliveryCities";
import { geminiConfigured, mayUseAi } from "../../lib/server/gemini";
import { understandPlace } from "../../lib/server/placeHelp";

// The map's search box: POST { text, lang } gives Gemini's readings of how the customer described
// a delivery place, each to choose from. Open to gift recipients too (they confirm their own
// address without an account), so Gemini has a limit per person and one for everyone. Nothing
// typed is saved. GET: whether this is on.

const AI_FOR_EVERYONE = 200;
const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  return NextResponse.json({ ai: geminiConfigured() }, noStore);
}

export async function POST(request: Request) {
  if (!geminiConfigured()) return NextResponse.json({ ai: false, places: [] }, noStore);
  const input = await request.json().catch(() => null) as { text?: unknown; lang?: unknown } | null;
  const text = typeof input?.text === "string" ? input.text.replace(/\s+/g, " ").trim() : "";
  if (text.length < placeTextLimits.min || text.length > placeTextLimits.max) {
    return NextResponse.json({ error: "Describe the place in a few words." }, { status: 400 });
  }
  let userId: string | undefined;
  try {
    userId = (await auth())?.user?.id;
  } catch {
    // Not signed in.
  }
  const person = userId || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "visitor";
  if (!mayUseAi("place", person, AI_FOR_EVERYONE)) return NextResponse.json({ ai: true, busy: true, places: [] }, noStore);
  try {
    await ensureSchema();
    const cities = await loadDeliveryCities();
    if (!cities.length) return NextResponse.json({ ai: true, places: [] }, noStore);
    const places = await understandPlace(text, input?.lang === "am" ? "am" : "en", cities);
    return NextResponse.json({ ai: true, places }, noStore);
  } catch (error) {
    console.error("[mesbo] Place help failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ai: true, places: [] }, noStore);
  }
}
