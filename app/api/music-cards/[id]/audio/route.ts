import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { mediaResponse } from "../../../../lib/server/giftReplies";
import { publicFileUrl } from "../../../../lib/server/storage";

// Plays a song. Anyone may listen: songs are previewed on the shop, and a hidden
// song must keep playing for recipients of gifts already sent with it.

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Song not found." }, { status: 404 });
  try {
    await ensureSchema();
    const result = await getDb().query<{ audio_data: Buffer | null; audio_storage_key: string | null; audio_content_type: string }>(
      "SELECT audio_data, audio_storage_key, audio_content_type FROM music_cards WHERE id = $1",
      [id],
    );
    const song = result.rows[0];
    if (!song) return NextResponse.json({ error: "Song not found." }, { status: 404 });
    // In Cloudflare R2 (public): the browser plays it from there.
    if (!song.audio_data && song.audio_storage_key) {
      return new Response(null, { status: 302, headers: { Location: publicFileUrl(song.audio_storage_key), "Cache-Control": "public, max-age=300" } });
    }
    if (!song.audio_data) return NextResponse.json({ error: "Song not found." }, { status: 404 });
    const response = mediaResponse(request, song.audio_data, song.audio_content_type);
    // The URL carries the file's version, so the browser may keep it for a day.
    if (new URL(request.url).searchParams.has("v")) response.headers.set("Cache-Control", "public, max-age=86400");
    return response;
  } catch {
    return NextResponse.json({ error: "The song could not be loaded." }, { status: 500 });
  }
}
