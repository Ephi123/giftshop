import { tKey } from "./i18n";

// Feelings shown in the "Say it the Ethiopian way" section of the shop.
// `note` is always Amharic: it goes onto the gift note for the recipient.
// The notes use the polite form or no "you" at all, so they suit anyone.
// `gloss` is an English rendering of the note, shown only in the English UI.
export type EthiopianFeeling = {
  key: string;
  symbol: string;
  word: string;
  sound: string;
  meaning: string;
  occasion: string;
  note: string;
  gloss: string;
};

export const ETHIOPIAN_FEELINGS: EthiopianFeeling[] = [
  {
    key: "love",
    symbol: "♡",
    word: "ፍቅር",
    sound: "fikir",
    meaning: tKey("Love"),
    occasion: tKey("For a partner, a mother, a best friend"),
    note: "ለውዴ፣ ከሙሉ ፍቅሬ ጋር።",
    gloss: "To my dear one, with all my love.",
  },
  {
    key: "thanks",
    symbol: "✿",
    word: "ምስጋና",
    sound: "misgana",
    meaning: tKey("Gratitude"),
    occasion: tKey("For a teacher, a host, someone who showed up"),
    note: "ስለ ሁሉም ነገር ከልብ አመሰግናለሁ።",
    gloss: "Thank you, from the heart, for everything.",
  },
  {
    key: "congrats",
    symbol: "✦",
    word: "እንኳን ደስ አለዎት",
    sound: "inkwan des alewot",
    meaning: tKey("Congratulations"),
    occasion: tKey("For a graduation, a wedding, a new baby, a new job"),
    note: "እንኳን ደስ አለዎት! ለደስታዎ ከልብ ደስ ብሎኛል።",
    gloss: "Congratulations! Your joy makes my heart glad.",
  },
  {
    key: "longing",
    symbol: "☾",
    word: "ናፍቆት",
    sound: "nafkot",
    meaning: tKey("Missing someone"),
    occasion: tKey("For family far away, at home or abroad"),
    note: "በጣም ናፍቄያለሁ። በቅርቡ እንገናኝ።",
    gloss: "I miss you so much. Let's meet again soon.",
  },
  {
    key: "holiday",
    symbol: "✺",
    word: "መልካም በዓል",
    sound: "melkam beal",
    meaning: tKey("Happy holiday"),
    occasion: tKey("For Enkutatash, Meskel, Genna, Timket, Fasika or Eid"),
    note: "መልካም በዓል! የሰላም፣ የጤናና የደስታ ይሁንልዎ።",
    gloss: "Happy holiday! May it bring you peace, health and joy.",
  },
  {
    key: "blessing",
    symbol: "✢",
    word: "ምርቃት",
    sound: "mirkat",
    meaning: tKey("Blessing"),
    occasion: tKey("For elders, birthdays and new beginnings"),
    note: "ፈጣሪ ረጅም ዕድሜና ጤና ይስጥዎ።",
    gloss: "May the Creator give you long life and good health.",
  },
];
