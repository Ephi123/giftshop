import { NextResponse } from "next/server";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { mapMusicCard, musicCardSelect, storeArtistPhoto } from "../../lib/server/musicCards";
import { parseMusicAudio, validateMusicCard } from "../../lib/musicCards";
import { songSeconds, trimSong } from "../../lib/server/audioTrim";
import { newKey, putFile, storageEnabled } from "../../lib/server/storage";

// GET: the songs shown on the shop (anyone). GET ?admin=1: every song, hidden ones
// too, with how many gifts used each (admins). POST: add a song with its file (admins).
// Only the part the admin picks (trimStart/trimEnd, at most half the song; the first
// half by default) is stored (lib/server/audioTrim.ts), unless the admin sends
// keepWhole: true, which stores the file as uploaded.

export async function GET(request: Request) {
  const adminView = new URL(request.url).searchParams.get("admin") === "1";
  if (adminView) {
    const access = await requireAdmin("catalog");
    if (!access.ok) return access.response;
  }
  try {
    await ensureSchema();
    const result = await getDb().query(
      adminView
        ? `SELECT cards.*, (SELECT count(*) FROM gifts WHERE gifts.music_card_id = cards.id::uuid)::int AS gift_count
             FROM (${musicCardSelect}) cards ORDER BY cards.sort_order, cards.title`
        : `${musicCardSelect} WHERE music_cards.is_active ORDER BY music_cards.sort_order, music_cards.created_at`,
    );
    return NextResponse.json(result.rows.map((row) => mapMusicCard(row as Record<string, unknown>)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[mesbo] Music cards could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The songs could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  let input: Record<string, unknown>;
  try {
    input = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Song data must be valid JSON." }, { status: 400 });
  }
  const checked = validateMusicCard(input);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const keepWhole = input?.keepWhole === true;
  const audio = parseMusicAudio(input?.audioData, input?.audioName, keepWhole);
  if ("error" in audio) return NextResponse.json({ error: audio.error }, { status: 400 });
  const trimmed = keepWhole ? null : trimSong(audio.data, { start: Number(input?.trimStart), end: Number(input?.trimEnd) });
  if (trimmed && "error" in trimmed) return NextResponse.json({ error: trimmed.error }, { status: 400 });
  const wholeSeconds = keepWhole ? songSeconds(audio.data) : null;
  const half = trimmed || {
    contentType: audio.contentType, data: audio.data, seconds: wholeSeconds, originalSeconds: wholeSeconds, start: null,
  };
  const fileName = trimmed ? `${audio.name.replace(/\.[a-z0-9]+$/i, "")} (clip).${trimmed.extension}` : audio.name;
  const card = checked.card;
  try {
    await ensureSchema();
    const db = getDb();
    if (card.categoryId) {
      const category = await db.query("SELECT 1 FROM music_categories WHERE id = $1", [card.categoryId]);
      if (!category.rowCount) return NextResponse.json({ error: "That category no longer exists. Choose another." }, { status: 400 });
    }
    const artistPhoto = await storeArtistPhoto(card.artistPhoto);
    if (artistPhoto === null) return NextResponse.json({ error: "This picture can't be used. Choose another one." }, { status: 400 });
    // With Cloudflare R2 set up, the song goes there (public) and only its key stays here.
    const audioKey = storageEnabled() ? await putFile("public", newKey("songs", half.contentType), half.data, half.contentType) : null;
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO music_cards (title, artist, category_id, lyrics, note, is_active, audio_content_type,
                                audio_file_name, audio_data, audio_storage_key, audio_size_bytes, audio_seconds, original_seconds, clip_start_seconds, artist_photo, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, (SELECT COALESCE(MAX(sort_order), 0) + 10 FROM music_cards))
       RETURNING id::text`,
      [card.title, card.artist, card.categoryId, card.lyrics, card.note, card.active,
        half.contentType, fileName, audioKey ? null : half.data, audioKey, half.data.length, half.seconds, half.originalSeconds, half.start, artistPhoto || null],
    );
    const saved = await db.query(`${musicCardSelect} WHERE music_cards.id = $1`, [inserted.rows[0].id]);
    return NextResponse.json(mapMusicCard(saved.rows[0] as Record<string, unknown>), { status: 201 });
  } catch (error) {
    console.error("[mesbo] Music card could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The song could not be saved." }, { status: 500 });
  }
}
