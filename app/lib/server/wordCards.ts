import type { WordCard, WordCardColour } from "../wordCards";

export const wordCardColumns = `id, symbol, word, sound, meaning_en, meaning_am, occasion_en, occasion_am,
  note, gloss, colour, sort_order, is_active`;

export function mapWordCard(row: Record<string, unknown>): WordCard {
  return {
    id: String(row.id),
    symbol: String(row.symbol ?? ""),
    word: String(row.word ?? ""),
    sound: String(row.sound ?? ""),
    meaningEn: String(row.meaning_en ?? ""),
    meaningAm: String(row.meaning_am ?? ""),
    occasionEn: String(row.occasion_en ?? ""),
    occasionAm: String(row.occasion_am ?? ""),
    note: String(row.note ?? ""),
    gloss: String(row.gloss ?? ""),
    colour: String(row.colour ?? "green") as WordCardColour,
    sortOrder: Number(row.sort_order ?? 0),
    active: row.is_active !== false,
  };
}
