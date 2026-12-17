import type { MusicCard, MusicCategory } from "../musicCards";
import { getDb } from "./db";
import { isPublicFileUrl, storePhoto } from "./storage";

// Music card rows with their category (Admin → Music cards). The song file itself is
// never selected here; it is served by /api/music-cards/[id]/audio.

export const musicCardSelect = `SELECT music_cards.id::text, music_cards.title, music_cards.artist, music_cards.lyrics,
       music_cards.note, music_cards.is_active, music_cards.sort_order, music_cards.audio_file_name,
       music_cards.audio_size_bytes, music_cards.audio_updated_at, music_cards.audio_seconds,
       music_cards.original_seconds, music_cards.clip_start_seconds,
       music_cards.artist_photo, music_cards.category_id::text AS category_id, music_categories.name AS category_name,
       music_categories.name_am AS category_name_am, music_categories.sort_order AS category_order
  FROM music_cards
  LEFT JOIN music_categories ON music_categories.id = music_cards.category_id`;

export async function listMusicCategories(): Promise<MusicCategory[]> {
  const result = await getDb().query<MusicCategory>('SELECT id::text, name, name_am AS "nameAm", sort_order AS "order" FROM music_categories ORDER BY sort_order, created_at');
  return result.rows;
}

/** A new picture goes to cloud storage; one sent back is ours already. Null: a link to another website. */
export async function storeArtistPhoto(photo: string): Promise<string | null> {
  return photo && !photo.startsWith("data:") && !isPublicFileUrl(photo) ? null : storePhoto(photo, "musicians");
}

export function mapMusicCard(row: Record<string, unknown>): MusicCard {
  const categoryId = row.category_id ? String(row.category_id) : null;
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    artist: String(row.artist ?? ""),
    categoryId,
    category: categoryId && row.category_name ? { id: categoryId, name: String(row.category_name), nameAm: String(row.category_name_am ?? ""), order: Number(row.category_order) } : null,
    artistPhoto: String(row.artist_photo ?? ""),
    lyrics: String(row.lyrics ?? ""),
    note: String(row.note ?? ""),
    active: row.is_active !== false,
    sortOrder: Number(row.sort_order ?? 0),
    audioName: String(row.audio_file_name ?? ""),
    audioSize: Number(row.audio_size_bytes ?? 0),
    audioVersion: row.audio_updated_at instanceof Date ? row.audio_updated_at.getTime() : Number(new Date(String(row.audio_updated_at ?? 0))),
    audioSeconds: row.audio_seconds === null || row.audio_seconds === undefined ? null : Number(row.audio_seconds),
    clipStart: row.clip_start_seconds === null || row.clip_start_seconds === undefined ? null : Number(row.clip_start_seconds),
    originalSeconds: row.original_seconds === null || row.original_seconds === undefined ? null : Number(row.original_seconds),
    ...(row.gift_count !== undefined ? { giftCount: Number(row.gift_count) } : {}),
  };
}
