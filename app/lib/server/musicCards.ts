import type { MusicCard } from "../musicCards";
import type { WordCardColour } from "../wordCards";

// Music card rows with their category (a word card). The song file itself is
// never selected here; it is served by /api/music-cards/[id]/audio.

export const musicCardSelect = `SELECT music_cards.id::text, music_cards.title, music_cards.artist, music_cards.lyrics,
       music_cards.note, music_cards.is_active, music_cards.sort_order, music_cards.audio_file_name,
       music_cards.audio_size_bytes, music_cards.audio_updated_at, music_cards.audio_seconds,
       music_cards.original_seconds, music_cards.clip_start_seconds,
       music_cards.word_card_id::text AS category_id, word_cards.word AS category_word,
       word_cards.symbol AS category_symbol, word_cards.colour AS category_colour,
       word_cards.meaning_en AS category_meaning_en, word_cards.meaning_am AS category_meaning_am
  FROM music_cards
  LEFT JOIN word_cards ON word_cards.id = music_cards.word_card_id`;

export function mapMusicCard(row: Record<string, unknown>): MusicCard {
  const categoryId = row.category_id ? String(row.category_id) : null;
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    artist: String(row.artist ?? ""),
    categoryId,
    category: categoryId && row.category_word
      ? {
          id: categoryId,
          word: String(row.category_word),
          symbol: String(row.category_symbol ?? ""),
          colour: String(row.category_colour ?? "green") as WordCardColour,
          meaningEn: String(row.category_meaning_en ?? ""),
          meaningAm: String(row.category_meaning_am ?? ""),
        }
      : null,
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
