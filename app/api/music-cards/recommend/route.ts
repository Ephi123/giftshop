import { NextResponse } from "next/server";
import { requireRoles } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { mapMusicCard, musicCardSelect } from "../../../lib/server/musicCards";
import { geminiConfigured, recommendSongs } from "../../../lib/server/songRecommend";
import { limits } from "../../../lib/validation";

// GET: whether suggestions use Google Gemini (so the page can say the note is sent
// to Google). POST { note, recipient }: up to 3 songs for a customer's gift note.
// Signed-in accounts only; each may ask Gemini 8 times in 10 minutes, after which
// the built-in matcher answers.

const AI_PER_WINDOW = 8;
const WINDOW_MS = 10 * 60_000;
const globalForLimits = globalThis as typeof globalThis & { mesboSongAiUse?: Map<string, number[]> };
const aiUse: Map<string, number[]> = globalForLimits.mesboSongAiUse ?? (globalForLimits.mesboSongAiUse = new Map<string, number[]>());

function mayUseAi(userId: string): boolean {
  const now = Date.now();
  const recent = (aiUse.get(userId) || []).filter((at) => now - at < WINDOW_MS);
  if (recent.length >= AI_PER_WINDOW) {
    aiUse.set(userId, recent);
    return false;
  }
  recent.push(now);
  aiUse.set(userId, recent);
  return true;
}

export async function GET() {
  return NextResponse.json({ ai: geminiConfigured() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  // Any signed-in account may ask: admins try checkout too, and it only reads the song list.
  const access = await requireRoles("customer", "admin", "delivery");
  if (!access.ok) return access.response;
  let input: { note?: unknown; recipient?: unknown };
  try {
    input = (await request.json()) as typeof input;
  } catch {
    return NextResponse.json({ error: "Send the note as JSON." }, { status: 400 });
  }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, limits.giftNote.max) : "";
  const recipient = typeof input.recipient === "string" ? input.recipient.trim().slice(0, 80) : "";
  if ([...note].length < 3) return NextResponse.json({ error: "Write a few words first." }, { status: 400 });
  try {
    await ensureSchema();
    const result = await getDb().query(`${musicCardSelect} WHERE music_cards.is_active ORDER BY music_cards.sort_order, music_cards.created_at`);
    const songs = result.rows.map((row) => mapMusicCard(row as Record<string, unknown>));
    // Only count requests that can reach Gemini, so a missing key doesn't use up the allowance.
    const allowAi = songs.length > 0 && geminiConfigured() && mayUseAi(access.session.user.id);
    const suggestions = await recommendSongs(note, recipient, songs, allowAi);
    return NextResponse.json(suggestions, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Song suggestions failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Song suggestions aren't available right now." }, { status: 500 });
  }
}
