import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { mapMusicCard, musicCardSelect, storeArtistPhoto } from "../../../lib/server/musicCards";
import { parseMusicAudio, validateMusicCard } from "../../../lib/musicCards";
import { songSeconds, trimSong } from "../../../lib/server/audioTrim";
import { deleteFile, newKey, putFile, storageEnabled } from "../../../lib/server/storage";

// Admins only. PATCH { move: "up" | "down" } swaps the song with its neighbour; any
// other PATCH body replaces the song's details, and its file when `audioData` is
// sent. DELETE removes a song no gift has used; a sent song can only be hidden.
// Only the part the admin picks (trimStart/trimEnd, at most half the song; the first
// half by default) is stored (lib/server/audioTrim.ts), unless the admin sends
// keepWhole: true, which stores the file as uploaded.

type Context = { params: Promise<{ id: string }> };
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export async function PATCH(request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isId(id)) return NextResponse.json({ error: "Song not found." }, { status: 404 });
  let input: Record<string, unknown>;
  try {
    input = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Song data must be valid JSON." }, { status: 400 });
  }
  await ensureSchema();
  const db = getDb();

  const move = input?.move;
  if (move === "up" || move === "down") {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const cards = await client.query<{ id: string }>("SELECT id::text FROM music_cards ORDER BY sort_order, title FOR UPDATE");
      const ids = cards.rows.map((row) => row.id);
      const at = ids.indexOf(id.toLowerCase());
      if (at < 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Song not found." }, { status: 404 });
      }
      const to = move === "up" ? at - 1 : at + 1;
      if (to >= 0 && to < ids.length) [ids[at], ids[to]] = [ids[to], ids[at]];
      for (const [position, cardId] of ids.entries()) {
        await client.query("UPDATE music_cards SET sort_order = $2 WHERE id = $1", [cardId, (position + 1) * 10]);
      }
      await client.query("COMMIT");
      return NextResponse.json({ moved: true });
    } catch {
      await client.query("ROLLBACK").catch(() => undefined);
      return NextResponse.json({ error: "The song could not be moved." }, { status: 500 });
    } finally {
      client.release();
    }
  }

  const checked = validateMusicCard(input);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const card = checked.card;
  const keepWhole = input?.keepWhole === true;
  const newAudio = input?.audioData ? parseMusicAudio(input.audioData, input.audioName, keepWhole) : null;
  if (newAudio && "error" in newAudio) return NextResponse.json({ error: newAudio.error }, { status: 400 });
  const trimmed = newAudio && !keepWhole ? trimSong(newAudio.data, { start: Number(input?.trimStart), end: Number(input?.trimEnd) }) : null;
  if (trimmed && "error" in trimmed) return NextResponse.json({ error: trimmed.error }, { status: 400 });
  try {
    if (card.categoryId) {
      const category = await db.query("SELECT 1 FROM music_categories WHERE id = $1", [card.categoryId]);
      if (!category.rowCount) return NextResponse.json({ error: "That category no longer exists. Choose another." }, { status: 400 });
    }
    const artistPhoto = await storeArtistPhoto(card.artistPhoto);
    if (artistPhoto === null) return NextResponse.json({ error: "This picture can't be used. Choose another one." }, { status: 400 });
    const values: unknown[] = [id, card.title, card.artist, card.categoryId, card.lyrics, card.note, card.active, artistPhoto || null];
    let audioSql = "";
    let oldAudioKey: string | null = null;
    if (newAudio) {
      const wholeSeconds = trimmed ? null : songSeconds(newAudio.data);
      const half = trimmed || {
        contentType: newAudio.contentType, data: newAudio.data, seconds: wholeSeconds, originalSeconds: wholeSeconds, start: null,
      };
      const fileName = trimmed ? `${newAudio.name.replace(/\.[a-z0-9]+$/i, "")} (clip).${trimmed.extension}` : newAudio.name;
      // With Cloudflare R2 set up, the song goes there (public) and only its key stays here.
      const audioKey = storageEnabled() ? await putFile("public", newKey("songs", half.contentType), half.data, half.contentType) : null;
      const before = await db.query<{ audio_storage_key: string | null }>("SELECT audio_storage_key FROM music_cards WHERE id = $1", [id]);
      oldAudioKey = before.rows[0]?.audio_storage_key ?? null;
      values.push(half.contentType, fileName, audioKey ? null : half.data, audioKey, half.data.length, half.seconds, half.originalSeconds, half.start);
      audioSql = `, audio_content_type = $9, audio_file_name = $10, audio_data = $11, audio_storage_key = $12, audio_size_bytes = $13,
              audio_seconds = $14, original_seconds = $15, clip_start_seconds = $16, audio_updated_at = now()`;
    }
    const updated = await db.query(
      `UPDATE music_cards
          SET title = $2, artist = $3, category_id = $4, lyrics = $5, note = $6, is_active = $7, artist_photo = $8, updated_at = now()${audioSql}
        WHERE id = $1`,
      values,
    );
    if (!updated.rowCount) return NextResponse.json({ error: "Song not found." }, { status: 404 });
    // The file it replaced is no longer needed.
    if (oldAudioKey) await deleteFile("public", oldAudioKey).catch(() => undefined);
    const saved = await db.query(`${musicCardSelect} WHERE music_cards.id = $1`, [id]);
    return NextResponse.json(mapMusicCard(saved.rows[0] as Record<string, unknown>));
  } catch (error) {
    console.error("[mesbo] Music card could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The song could not be saved." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isId(id)) return NextResponse.json({ error: "Song not found." }, { status: 404 });
  try {
    await ensureSchema();
    const db = getDb();
    const used = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM gifts WHERE music_card_id = $1", [id]);
    if (used.rows[0]?.count) {
      return NextResponse.json(
        { error: `This song was sent with ${used.rows[0].count} gift${used.rows[0].count === 1 ? "" : "s"}, so its recipients still need it. Hide it instead to take it off the shop.` },
        { status: 409 },
      );
    }
    const result = await db.query<{ audio_storage_key: string | null }>("DELETE FROM music_cards WHERE id = $1 RETURNING audio_storage_key", [id]);
    if (!result.rowCount) return NextResponse.json({ error: "Song not found." }, { status: 404 });
    const removedKey = result.rows[0]?.audio_storage_key;
    if (removedKey) await deleteFile("public", removedKey).catch(() => undefined);
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "The song could not be deleted." }, { status: 500 });
  }
}
