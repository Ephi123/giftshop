import { limits } from "./validation";

// Music cards: songs admins add (Admin → Music cards), in categories the admin writes, with
// the musician's picture. Customers play a song on the shop and send
// it with their gift; the recipient hears it and reads its lyrics after opening.
// `note` is the words that go on the gift note with the song.
// Only a clip of each song is kept, at most half of it, picked by the admin (see
// lib/server/audioTrim.ts).

export type MusicCategory = {
  id: string;
  name: string;
  /** Empty: the English name shows in Amharic too. */
  nameAm: string;
  /** Its place among the categories. */
  order: number;
};

/** The category's name in the reader's language. */
export const categoryName = (category: MusicCategory, lang: string) => (lang === "am" && category.nameAm ? category.nameAm : category.name);

export const musicCategoryLimit = 40;

export function checkMusicCategory(value: unknown): { category: Pick<MusicCategory, "name" | "nameAm"> } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const word = (field: unknown) => (typeof field === "string" ? field.replace(/\s+/g, " ").trim() : "");
  const name = word(raw.name), nameAm = word(raw.nameAm);
  if (!name) return { error: "Write the category's name." };
  if ([...name].length > musicCategoryLimit || [...nameAm].length > musicCategoryLimit) return { error: `Keep the name under ${musicCategoryLimit} characters.` };
  return { category: { name, nameAm } };
}

export type MusicCardInput = {
  title: string;
  artist: string;
  /** The musician's picture; empty: none. */
  artistPhoto: string;
  categoryId: string | null;
  lyrics: string;
  note: string;
  active: boolean;
};

export type MusicCard = MusicCardInput & {
  id: string;
  sortOrder: number;
  category: MusicCategory | null;
  audioName: string;
  audioSize: number;
  /** Changes when the song file changes; part of the audio URL so browsers fetch the new file. */
  audioVersion: number;
  /** How long the stored half plays, and how long the uploaded song was. */
  audioSeconds: number | null;
  originalSeconds: number | null;
  /** Where the kept clip starts in the original song; null when the whole song is kept. */
  clipStart: number | null;
  /** Gifts sent with this song. Only in the admin list. */
  giftCount?: number;
};

export const musicCardLimits = {
  title: 80,
  artist: 80,
  lyrics: 6000,
  note: limits.giftNote.max,
  /** The upload; only half of it is kept. */
  audioBytes: 25 * 1024 * 1024,
};

/** MP3 and WAV can be trimmed without re-encoding. */
export const musicAudioTypes = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"];
export const musicAudioAccept = ".mp3,.wav,audio/mpeg,audio/wav";
/** A song kept whole (not trimmed) may be in any of these formats. */
export const musicWholeAudioTypes = [...musicAudioTypes, "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac", "audio/ogg", "audio/webm", "audio/flac", "audio/x-flac"];
export const musicWholeAudioAccept = "audio/*,.mp3,.wav,.m4a,.aac,.ogg,.webm,.flac";

export const emptyMusicCard: MusicCardInput = {
  title: "",
  artist: "",
  artistPhoto: "",
  categoryId: null,
  lyrics: "",
  note: "",
  active: true,
};

export function musicAudioUrl(card: Pick<MusicCard, "id" | "audioVersion">): string {
  return `/api/music-cards/${encodeURIComponent(card.id)}/audio?v=${card.audioVersion}`;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Checks a card sent to the API (without its song file). Returns the cleaned card or the first problem. */
export function validateMusicCard(value: unknown): { card: MusicCardInput } | { error: string } {
  if (typeof value !== "object" || value === null) return { error: "Card data is missing." };
  const input = value as Record<string, unknown>;
  const card: MusicCardInput = {
    title: text(input.title),
    artist: text(input.artist),
    artistPhoto: text(input.artistPhoto),
    categoryId: text(input.categoryId) || null,
    lyrics: typeof input.lyrics === "string" ? input.lyrics.replace(/\r\n/g, "\n").trim() : "",
    note: text(input.note),
    active: input.active !== false,
  };
  if (!card.title) return { error: "Give the song a title." };
  if ([...card.title].length > musicCardLimits.title) return { error: `Keep the title under ${musicCardLimits.title} characters.` };
  if ([...card.artist].length > musicCardLimits.artist) return { error: `Keep the artist under ${musicCardLimits.artist} characters.` };
  if (card.artistPhoto && (card.artistPhoto.length > 700_000 || !/^(data:image\/jpeg;base64,[a-z0-9+/]+=*|https:\/\/[^\s"'<>]+)$/i.test(card.artistPhoto))) {
    return { error: "This picture can't be used. Choose another one." };
  }
  if ([...card.lyrics].length > musicCardLimits.lyrics) return { error: `Keep the lyrics under ${musicCardLimits.lyrics} characters.` };
  if ([...card.note].length > musicCardLimits.note) return { error: `Keep the gift note words under ${musicCardLimits.note} characters.` };
  if (card.categoryId && !isUuid(card.categoryId)) return { error: "Choose a category from the list." };
  return { card };
}

/** Checks an uploaded song file sent as a data URL. */
export function parseMusicAudio(dataUrl: unknown, name: unknown, keepWhole = false): { contentType: string; data: Buffer; name: string } | { error: string } {
  if (typeof dataUrl !== "string" || !dataUrl) return { error: "Add the song file." };
  const match = dataUrl.match(/^data:(audio\/[a-z0-9.+-]+)(?:;[a-z0-9=.+-]+)*;base64,/i);
  const contentType = match?.[1]?.toLowerCase();
  if (!match || !contentType || !(keepWhole ? musicWholeAudioTypes : musicAudioTypes).includes(contentType)) {
    return { error: keepWhole
      ? "Choose an audio file: MP3, M4A, AAC, OGG, WEBM, FLAC or WAV."
      : "Only MP3 and WAV songs can be trimmed. Convert the song to MP3, or keep the whole song." };
  }
  if (dataUrl.length > Math.ceil(musicCardLimits.audioBytes * 1.37) + 200) return { error: "Choose a song file smaller than 25 MB." };
  const data = Buffer.from(dataUrl.slice(match[0].length), "base64");
  if (!data.length) return { error: "That file is empty. Choose another one." };
  if (data.length > musicCardLimits.audioBytes) return { error: "Choose a song file smaller than 25 MB." };
  const cleanName = (typeof name === "string" ? name : "").replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 120) || "song";
  return { contentType: contentType === "audio/mp3" ? "audio/mpeg" : contentType, data, name: cleanName };
}

export function isMusicCard(value: unknown): value is MusicCard {
  if (typeof value !== "object" || value === null) return false;
  const card = value as Record<string, unknown>;
  return typeof card.id === "string" && typeof card.title === "string" && typeof card.artist === "string" &&
    typeof card.lyrics === "string" && typeof card.note === "string" && typeof card.audioVersion === "number";
}

// ---- Lyrics ------------------------------------------------------------------
// Lyrics may carry a time per line, as in LRC files: "[1:23.45] a line". Admins set
// them with "Sync lyrics"; the recipient's page then highlights each line as it's sung.

export type LyricLine = { time: number | null; text: string };

const STAMP = /^\s*\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s?/;

export function parseLyrics(lyrics: string): LyricLine[] {
  return lyrics.replace(/\r\n/g, "\n").split("\n").map((raw) => {
    const match = raw.match(STAMP);
    if (!match) return { time: null, text: raw.trim() };
    const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
    return { time: Number(match[1]) * 60 + Number(match[2]) + fraction, text: raw.slice(match[0].length).trim() };
  });
}

/** The lyrics without their timings, for reading. */
export function plainLyrics(lyrics: string): string {
  return parseLyrics(lyrics).map((line) => line.text).join("\n").trim();
}

export function hasTimedLyrics(lyrics: string): boolean {
  const lines = parseLyrics(lyrics).filter((line) => line.text);
  return lines.length > 0 && lines.every((line) => line.time !== null);
}

export function lyricStamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  return `[${minutes}:${(safe - minutes * 60).toFixed(2).padStart(5, "0")}]`;
}

/**
 * When each sung line starts. Timed lyrics use their times; otherwise the lines are
 * spread over the song by length, which is close enough to follow along.
 */
export function lyricTimeline(lyrics: string, duration: number): { start: number; text: string }[] {
  const lines = parseLyrics(lyrics).filter((line) => line.text);
  if (!lines.length) return [];
  if (lines.every((line) => line.time !== null)) {
    return lines.map((line) => ({ start: line.time as number, text: line.text })).sort((a, b) => a.start - b.start);
  }
  if (!duration) return lines.map((line) => ({ start: Number.POSITIVE_INFINITY, text: line.text }));
  const weights = lines.map((line) => [...line.text].length + 12);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let at = 0;
  return lines.map((line, index) => {
    const start = (at / total) * duration;
    at += weights[index];
    return { start, text: line.text };
  });
}