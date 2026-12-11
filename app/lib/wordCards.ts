import { limits } from "./validation";

// Word cards: the "Say it the Ethiopian way" cards on the shop. Admins create and
// edit them (Admin → Word cards); anyone can tap one to put its words on a gift note.
// `note` is the text that goes onto the gift note. `gloss` is its English meaning,
// shown only in the English UI. Amharic fields fall back to English when empty.

export const wordCardColours = ["green", "red", "blue", "gold"] as const;
export type WordCardColour = (typeof wordCardColours)[number];

export const wordCardColourNames: Record<WordCardColour, string> = {
  green: "Green, gold & red (classic)",
  red: "Red",
  blue: "Blue",
  gold: "Gold",
};

export type WordCardInput = {
  symbol: string;
  word: string;
  sound: string;
  meaningEn: string;
  meaningAm: string;
  occasionEn: string;
  occasionAm: string;
  note: string;
  gloss: string;
  colour: WordCardColour;
  active: boolean;
};

export type WordCard = WordCardInput & { id: string; sortOrder: number };

export const wordCardLimits = {
  symbol: 4,
  word: 40,
  sound: 40,
  meaning: 60,
  occasion: 120,
  note: limits.giftNote.max,
  gloss: 240,
};

export const emptyWordCard: WordCardInput = {
  symbol: "♡",
  word: "",
  sound: "",
  meaningEn: "",
  meaningAm: "",
  occasionEn: "",
  occasionAm: "",
  note: "",
  gloss: "",
  colour: "green",
  active: true,
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Checks a card sent to the API. Returns the cleaned card or the first problem. */
export function validateWordCard(input: unknown): { card: WordCardInput } | { error: string } {
  if (typeof input !== "object" || input === null) return { error: "Card data is missing." };
  const raw = input as Record<string, unknown>;
  const card: WordCardInput = {
    symbol: text(raw.symbol),
    word: text(raw.word),
    sound: text(raw.sound),
    meaningEn: text(raw.meaningEn),
    meaningAm: text(raw.meaningAm),
    occasionEn: text(raw.occasionEn),
    occasionAm: text(raw.occasionAm),
    note: text(raw.note),
    gloss: text(raw.gloss),
    colour: wordCardColours.includes(raw.colour as WordCardColour) ? (raw.colour as WordCardColour) : "green",
    active: raw.active !== false,
  };
  if (!card.word) return { error: "Give the card a title word." };
  if (!card.note) return { error: "Write the words that go on the gift note." };
  const tooLong: [string, string, number][] = [
    ["symbol", card.symbol, wordCardLimits.symbol],
    ["title word", card.word, wordCardLimits.word],
    ["pronunciation", card.sound, wordCardLimits.sound],
    ["meaning (English)", card.meaningEn, wordCardLimits.meaning],
    ["meaning (Amharic)", card.meaningAm, wordCardLimits.meaning],
    ["occasion (English)", card.occasionEn, wordCardLimits.occasion],
    ["occasion (Amharic)", card.occasionAm, wordCardLimits.occasion],
    ["note words", card.note, wordCardLimits.note],
    ["English meaning of the note", card.gloss, wordCardLimits.gloss],
  ];
  for (const [name, value, max] of tooLong) {
    if ([...value].length > max) return { error: `Keep the ${name} under ${max} characters.` };
  }
  return { card };
}

export function isWordCard(value: unknown): value is WordCard {
  if (typeof value !== "object" || value === null) return false;
  const card = value as Record<string, unknown>;
  return typeof card.id === "string" && typeof card.word === "string" && typeof card.note === "string";
}

/** The first cards, added to the database the first time the table is created. */
export const DEFAULT_WORD_CARDS: WordCardInput[] = [
  {
    symbol: "♡", word: "ፍቅር", sound: "fikir", meaningEn: "Love", meaningAm: "ፍቅር",
    occasionEn: "For a partner, a mother, a best friend", occasionAm: "ለትዳር አጋር፣ ለእናት፣ ለቅርብ ጓደኛ",
    note: "ለውዴ፣ ከሙሉ ፍቅሬ ጋር።", gloss: "To my dear one, with all my love.", colour: "red", active: true,
  },
  {
    symbol: "✿", word: "ምስጋና", sound: "misgana", meaningEn: "Gratitude", meaningAm: "ምስጋና",
    occasionEn: "For a teacher, a host, someone who showed up", occasionAm: "ለመምህር፣ ለጋባዥ፣ ከጎንዎ ለቆመ ሰው",
    note: "ስለ ሁሉም ነገር ከልብ አመሰግናለሁ።", gloss: "Thank you, from the heart, for everything.", colour: "green", active: true,
  },
  {
    symbol: "✦", word: "እንኳን ደስ አለዎት", sound: "inkwan des alewot", meaningEn: "Congratulations", meaningAm: "እንኳን ደስ አለዎት",
    occasionEn: "For a graduation, a wedding, a new baby, a new job", occasionAm: "ለምረቃ፣ ለሠርግ፣ ለአዲስ ልጅ፣ ለአዲስ ሥራ",
    note: "እንኳን ደስ አለዎት! ለደስታዎ ከልብ ደስ ብሎኛል።", gloss: "Congratulations! Your joy makes my heart glad.", colour: "green", active: true,
  },
  {
    symbol: "☾", word: "ናፍቆት", sound: "nafkot", meaningEn: "Missing someone", meaningAm: "ናፍቆት",
    occasionEn: "For family far away, at home or abroad", occasionAm: "በሀገር ውስጥም ሆነ በውጭ ሩቅ ላሉ ቤተሰቦች",
    note: "በጣም ናፍቄያለሁ። በቅርቡ እንገናኝ።", gloss: "I miss you so much. Let's meet again soon.", colour: "blue", active: true,
  },
  {
    symbol: "✺", word: "መልካም በዓል", sound: "melkam beal", meaningEn: "Happy holiday", meaningAm: "መልካም በዓል",
    occasionEn: "For Enkutatash, Meskel, Genna, Timket, Fasika or Eid", occasionAm: "ለእንቁጣጣሽ፣ ለመስቀል፣ ለገና፣ ለጥምቀት፣ ለፋሲካ ወይም ለዒድ",
    note: "መልካም በዓል! የሰላም፣ የጤናና የደስታ ይሁንልዎ።", gloss: "Happy holiday! May it bring you peace, health and joy.", colour: "gold", active: true,
  },
  {
    symbol: "✢", word: "ምርቃት", sound: "mirkat", meaningEn: "Blessing", meaningAm: "ምርቃት",
    occasionEn: "For elders, birthdays and new beginnings", occasionAm: "ለአረጋውያን፣ ለልደት እና ለአዲስ ጅማሮ",
    note: "ፈጣሪ ረጅም ዕድሜና ጤና ይስጥዎ።", gloss: "May the Creator give you long life and good health.", colour: "green", active: true,
  },
];
