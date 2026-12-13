import type { Lang } from "./i18n";
import type { ShopPackage } from "./packages";
import type { Product } from "./shop";

// "Help me choose": the admin says who each product and package suits, the customer
// answers a few questions about the person, and the shop suggests gifts. What doesn't
// suit the person is left out here, by rule; Google Gemini (lib/server/giftFinder.ts)
// only picks among what is left, and without it suggestGifts() below picks.

type Option = { key: string; en: string; am: string };
/** en and am name it on buttons; phrase goes into a sentence; words find it in a gift's own text. */
type Occasion = Option & { phrase: string; words: string[] };
type Interest = Option & { phrase: string; words: string[] };

export const giftRelations: (Option & { phrase: string })[] = [
  { key: "partner", en: "Wife, husband or partner", am: "የትዳር ወይም የፍቅር አጋር", phrase: "a partner" },
  { key: "parent", en: "Mother or father", am: "እናት ወይም አባት", phrase: "a parent" },
  { key: "child", en: "Son or daughter", am: "ልጅ", phrase: "a child" },
  { key: "sibling", en: "Sister or brother", am: "እህት ወይም ወንድም", phrase: "a sister or brother" },
  { key: "grandparent", en: "Grandparent", am: "አያት", phrase: "a grandparent" },
  { key: "relative", en: "Other family", am: "ዘመድ", phrase: "family" },
  { key: "friend", en: "Friend", am: "ጓደኛ", phrase: "a friend" },
  { key: "colleague", en: "Colleague or boss", am: "የሥራ ባልደረባ", phrase: "a colleague" },
];

export const giftOccasions: Occasion[] = [
  { key: "birthday", en: "Birthday", am: "ልደት", phrase: "a birthday", words: ["birthday", "ልደት"] },
  { key: "love", en: "Valentine or anniversary", am: "የፍቅረኞች ቀን ወይም የትዳር በዓል", phrase: "a day for two", words: ["valentine", "anniversary", "romantic", "rose", "ፍቅር", "ጽጌረዳ"] },
  { key: "wedding", en: "Wedding", am: "ሠርግ", phrase: "a wedding", words: ["wedding", "bride", "groom", "ሠርግ", "ሰርግ", "ሙሽራ"] },
  { key: "holiday", en: "Holiday", am: "የዓመት በዓል", phrase: "a holiday", words: ["holiday", "christmas", "genna", "easter", "fasika", "enkutatash", "meskel", "timket", "eid", "በዓል", "ገና", "ፋሲካ"] },
  { key: "graduation", en: "Graduation or new job", am: "ምረቃ ወይም አዲስ ሥራ", phrase: "a graduation or a new job", words: ["graduation", "graduate", "new job", "promotion", "ምረቃ"] },
  { key: "baby", en: "New baby", am: "አዲስ ሕፃን", phrase: "a new baby", words: ["baby", "newborn", "ሕፃን", "ህፃን"] },
  { key: "home", en: "New home", am: "አዲስ ቤት", phrase: "a new home", words: ["housewarming", "new home", "አዲስ ቤት"] },
  { key: "thanks", en: "To say thank you", am: "ምስጋና", phrase: "saying thank you", words: ["thank", "ምስጋና"] },
  { key: "care", en: "Get well or comfort", am: "ማጽናኛ ወይም መልካም ጤና", phrase: "comfort and care", words: ["get well", "comfort", "cozy", "soothing", "ጤና"] },
  { key: "just", en: "Just because", am: "እንዲሁ ለማስደሰት", phrase: "any day", words: [] },
];

export const giftInterests: Interest[] = [
  { key: "coffee", en: "Coffee and tea", am: "ቡና እና ሻይ", phrase: "coffee and tea", words: ["coffee", "tea", "mug", "jebena", "espresso", "ቡና", "ሻይ", "ጀበና"] },
  { key: "cooking", en: "Cooking", am: "ምግብ ማብሰል", phrase: "cooking", words: ["cook", "kitchen", "spice", "berbere", "shiro", "tef", "honey", "baking", "ምግብ", "በርበሬ", "ሽሮ", "ጤፍ", "ማር"] },
  { key: "sweets", en: "Sweets and treats", am: "ጣፋጭ", phrase: "sweet things", words: ["chocolate", "sweet", "cake", "cookie", "candy", "treat", "ቸኮሌት", "ጣፋጭ", "ኬክ"] },
  { key: "flowers", en: "Flowers and plants", am: "አበባ እና ተክል", phrase: "flowers", words: ["flower", "rose", "bouquet", "plant", "stems", "garden", "አበባ", "አበቦች", "ጽጌረዳ", "ተክል"] },
  { key: "home", en: "A nice home", am: "የቤት ማስዋቢያ", phrase: "a nice home", words: ["home", "candle", "vase", "throw", "blanket", "cushion", "decor", "ሻማ", "ለቤት", "ብርድ ልብስ"] },
  { key: "fashion", en: "Clothes and jewellery", am: "ልብስ እና ጌጣጌጥ", phrase: "nice clothes and jewellery", words: ["scarf", "dress", "shirt", "jewellery", "jewelry", "necklace", "earring", "bracelet", "ring", "watch", "bag", "wallet", "leather", "ልብስ", "ጌጥ", "ሐብል", "ቦርሳ", "ቆዳ", "ሰዓት"] },
  { key: "beauty", en: "Beauty and care", am: "ውበት እና እንክብካቤ", phrase: "looking after themselves", words: ["perfume", "soap", "skin", "beauty", "spa", "lotion", "oil", "cosmetic", "ሽቶ", "ሳሙና", "ውበት", "ቅባት"] },
  { key: "reading", en: "Books and writing", am: "መጽሐፍ እና ጽሑፍ", phrase: "reading and writing", words: ["book", "journal", "notebook", "pen", "read", "novel", "መጽሐፍ", "ማስታወሻ", "ብዕር"] },
  { key: "music", en: "Music", am: "ሙዚቃ", phrase: "music", words: ["music", "song", "guitar", "krar", "speaker", "headphone", "ሙዚቃ", "ዘፈን", "ክራር"] },
  { key: "art", en: "Art and handmade things", am: "ሥነ ጥበብ እና የእጅ ሥራ", phrase: "handmade things", words: ["painting", "handmade", "hand-thrown", "handwoven", "woven", "craft", "pottery", "basket", "ሥዕል", "በእጅ", "ሸክላ", "መሶብ"] },
  { key: "sport", en: "Sport and outdoors", am: "ስፖርት", phrase: "sport", words: ["sport", "football", "gym", "fitness", "running", "outdoor", "hiking", "ስፖርት", "እግር ኳስ"] },
  { key: "tech", en: "Phones and gadgets", am: "ቴክኖሎጂ", phrase: "gadgets", words: ["phone", "charger", "gadget", "smart", "headphone", "speaker", "ስልክ", "ቴክኖሎጂ"] },
  { key: "play", en: "Toys and games", am: "መጫወቻ እና ጨዋታ", phrase: "games and play", words: ["toy", "game", "puzzle", "doll", "teddy", "plush", "kids", "መጫወቻ", "ጨዋታ", "አሻንጉሊት"] },
  { key: "culture", en: "Ethiopian tradition", am: "የኢትዮጵያ ባህል", phrase: "Ethiopian tradition", words: ["habesha", "ethiopian", "traditional", "netela", "gabi", "kemis", "jebena", "mesob", "tibeb", "ሐበሻ", "ባህል", "ነጠላ", "ጋቢ", "ቀሚስ", "መሶብ"] },
  { key: "faith", en: "Faith", am: "እምነት", phrase: "their faith", words: ["cross", "icon", "prayer", "bible", "quran", "church", "መስቀል", "ጸሎት", "መጽሐፍ ቅዱስ", "ቁርኣን"] },
];

export type GiftSex = "female" | "male";

/** Who a product or package suits, set by the admin. Empty lists and nulls: anyone. */
export type GiftFit = {
  sex: GiftSex | "any";
  /** Both null: all ages. Only one: "18 and over", "up to 12". */
  ageFrom: number | null;
  ageTo: number | null;
  relations: string[];
  occasions: string[];
  interests: string[];
};

export const everyone: GiftFit = { sex: "any", ageFrom: null, ageTo: null, relations: [], occasions: [], interests: [] };
export const MAX_AGE = 120;

const keysOf = (options: Option[], value: unknown) =>
  (Array.isArray(value) ? options.filter((option) => value.includes(option.key)).map((option) => option.key) : []);
const isAge = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_AGE;

/** Checks what an admin sends; only known choices are kept. */
export function checkGiftFit(value: unknown): { fit: GiftFit } | { error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { error: "Say who the gift suits." };
  const input = value as Record<string, unknown>;
  const ageFrom = input.ageFrom ?? null;
  const ageTo = input.ageTo ?? null;
  if ((ageFrom !== null && !isAge(ageFrom)) || (ageTo !== null && !isAge(ageTo))) return { error: `Enter ages as whole numbers from 0 to ${MAX_AGE}.` };
  if (ageFrom !== null && ageTo !== null && ageTo < ageFrom) return { error: "The “to” age can't be lower than the “from” age." };
  return {
    fit: {
      sex: input.sex === "female" || input.sex === "male" ? input.sex : "any",
      ageFrom, ageTo,
      relations: keysOf(giftRelations, input.relations),
      occasions: keysOf(giftOccasions, input.occasions),
      interests: keysOf(giftInterests, input.interests),
    },
  };
}

/** The saved choice, or "everyone" when the admin hasn't set it yet. */
export function readGiftFit(value: unknown): GiftFit {
  const checked = checkGiftFit(value);
  return "fit" in checked ? checked.fit : everyone;
}

const names = (options: Option[], keys: string[]) => options.filter((option) => keys.includes(option.key)).map((option) => option.en);
export const agesInWords = ({ ageFrom, ageTo }: Pick<GiftFit, "ageFrom" | "ageTo">) =>
  (ageFrom === null && ageTo === null ? "all ages" : ageTo === null ? `${ageFrom} and over` : ageFrom === null ? `up to ${ageTo}` : `${ageFrom} to ${ageTo}`);

/** For the admin's lists and for Gemini: "Women · 18 to 40 · Friend · Birthday". */
export function describeGiftFit(fit: GiftFit): string {
  const parts = [
    ...(fit.sex === "female" ? ["Women and girls"] : fit.sex === "male" ? ["Men and boys"] : []),
    ...(fit.ageFrom !== null || fit.ageTo !== null ? [`Age ${agesInWords(fit)}`] : []),
    ...names(giftRelations, fit.relations), ...names(giftOccasions, fit.occasions), ...names(giftInterests, fit.interests),
  ];
  return parts.length ? parts.join(" · ") : "Everyone, all ages";
}

// ---------- The customer's answers ----------

export type GiftAnswers = {
  relation: string;
  sex: GiftSex | "";
  age: number | null;
  occasion: string;
  interests: string[];
  /** The most to spend, in birr. */
  budget: number | null;
  /** Anything else, in the customer's words. */
  about: string;
};

export const noAnswers: GiftAnswers = { relation: "", sex: "", age: null, occasion: "", interests: [], budget: null, about: "" };
export const ABOUT_MAX = 300;

/** Keeps only valid answers: a question left out simply doesn't narrow the gifts. */
export function readGiftAnswers(value: unknown): GiftAnswers {
  const input = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    relation: keysOf(giftRelations, [input.relation])[0] ?? "",
    sex: input.sex === "female" || input.sex === "male" ? input.sex : "",
    age: isAge(input.age) ? input.age : null,
    occasion: keysOf(giftOccasions, [input.occasion])[0] ?? "",
    interests: keysOf(giftInterests, input.interests),
    budget: typeof input.budget === "number" && Number.isFinite(input.budget) && input.budget > 0 ? input.budget : null,
    about: typeof input.about === "string" ? input.about.replace(/\s+/g, " ").trim().slice(0, ABOUT_MAX) : "",
  };
}

/** For Gemini: the answers in words. */
export const describeAnswers = (answers: GiftAnswers) => ({
  giftIsFor: names(giftRelations, [answers.relation])[0] ?? "not said",
  sex: answers.sex || "not said",
  age: answers.age ?? "not said",
  occasion: names(giftOccasions, [answers.occasion])[0] ?? "not said",
  loves: names(giftInterests, answers.interests),
  budgetInBirr: answers.budget ?? "not said",
  alsoSaid: answers.about,
});

// ---------- Suggestions ----------

export type GiftReason = { reasonEn: string; reasonAm: string };
export type SuggestedGift = GiftReason & (
  | { kind: "product"; product: Product }
  /** budget: a budget package, fitted to this amount in birr. */
  | { kind: "package"; pkg: ShopPackage; budget?: number }
);
export type GiftSuggestions = {
  source: "ai" | "basic";
  gifts: SuggestedGift[];
  /** Whether "Show other ideas" would find more. */
  more: boolean;
  /** When everything that suits the person costs more than the budget: the lowest price. */
  lowest?: number;
};

export const reasonIn = (gift: GiftReason, lang: Lang) => (lang === "am" ? gift.reasonAm || gift.reasonEn : gift.reasonEn || gift.reasonAm);

/** Whether the admin's choice allows this person. A question not answered rules nothing out. */
export function suitsPerson(fit: GiftFit, { sex, age, relation }: GiftAnswers): boolean {
  if (sex && fit.sex !== "any" && fit.sex !== sex) return false;
  if (age !== null && ((fit.ageFrom !== null && age < fit.ageFrom) || (fit.ageTo !== null && age > fit.ageTo))) return false;
  return !relation || !fit.relations.length || fit.relations.includes(relation);
}

/**
 * What a package is good for when the admin hasn't said: all that its products are good
 * for together. Whether it suits a person is asked of each product instead.
 */
export function fitOfContents(fits: GiftFit[]): GiftFit {
  const all = (field: "relations" | "occasions" | "interests") => [...new Set(fits.flatMap((fit) => fit[field]))];
  const from = fits.flatMap((fit) => (fit.ageFrom === null ? [] : [fit.ageFrom]));
  const to = fits.flatMap((fit) => (fit.ageTo === null ? [] : [fit.ageTo]));
  return {
    sex: fits.find((fit) => fit.sex !== "any")?.sex ?? "any",
    ageFrom: from.length ? Math.max(...from) : null,
    ageTo: to.length ? Math.min(...to) : null,
    relations: all("relations"), occasions: all("occasions"), interests: all("interests"),
  };
}

/** English words are found whole or with an ending ("rose" finds "roses", not "prose"); Amharic ones anywhere, after prefixes too. */
const mentions = (text: string, words: string[]) =>
  words.some((word) => (/^[a-z]/.test(word) ? new RegExp(`\\b${word}(s|es|er|ing)?\\b`, "i").test(text) : text.includes(word)));

export type GiftForScoring = { fit: GiftFit; /** Name, description, category… in English and Amharic. */ text: string };

/** "For …" in Amharic: ለ takes the place of a leading የ (የትዳር, ለትዳር). */
const forAm = (name: string) => `ለ${name.replace(/^የ/, "")}`;

/** How well a gift that suits the person goes with the other answers, and why. */
export function scoreGift({ fit, text }: GiftForScoring, answers: GiftAnswers): GiftReason & { score: number } {
  let score = 0;
  const en: string[] = [];
  const am: string[] = [];
  const occasion = giftOccasions.find((option) => option.key === answers.occasion);
  if (occasion) {
    const chosen = fit.occasions.includes(occasion.key);
    if (chosen || mentions(text, occasion.words)) {
      score += chosen ? 4 : 2;
      en.push(`right for ${occasion.phrase}`);
      am.push(`${forAm(occasion.am)} ተስማሚ ነው`);
    } else if (fit.occasions.length) score -= 2;
  }
  // What they love: picked from the list, or found in the customer's own words.
  const loved = giftInterests
    .filter((option) => answers.interests.includes(option.key) || (answers.about && mentions(answers.about, option.words)))
    .map((option) => ({ option, points: fit.interests.includes(option.key) ? 3 : mentions(text, option.words) ? 2 : 0 }))
    .filter((match) => match.points > 0)
    .sort((a, b) => b.points - a.points);
  if (loved.length) {
    score += loved.slice(0, 3).reduce((sum, match) => sum + match.points, 0);
    en.push(`goes with a love of ${loved[0].option.phrase}`);
    am.push(`${loved[0].option.am} ለሚወድ ሰው ይስማማል`);
  }
  const relation = giftRelations.find((option) => option.key === answers.relation);
  if (relation && fit.relations.includes(relation.key)) {
    score += 3;
    en.push(`chosen with ${relation.phrase} in mind`);
    am.push(`${forAm(relation.am)} የተመረጠ ነው`);
  }
  if (answers.sex && fit.sex === answers.sex) score += 2;
  if (answers.age !== null && (fit.ageFrom !== null || fit.ageTo !== null)) {
    score += 2;
    en.push("suits their age");
    am.push("ለዕድሜያቸው ይስማማል");
  }
  const sentence = en.slice(0, 2).join(" and ");
  return {
    score,
    reasonEn: sentence ? `${sentence[0].toUpperCase()}${sentence.slice(1)}.` : "A gift that suits most people.",
    reasonAm: am.length ? `${am.slice(0, 2).join("፤ ")}።` : "ለብዙ ሰው የሚስማማ ስጦታ ነው።",
  };
}
