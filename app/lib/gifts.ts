export type GiftRecord = {
  id: string;
  recipient: string;
  note: string;
  // No longer used: the recipient opens the gift with the gift code. Kept so older saved drafts still load.
  password?: string;
  unlockAt: string;
  /** "" with mediaType null when the gift carries only a song. */
  mediaName: string;
  mediaType: "video" | "audio" | null;
  mediaData: string;
  /** A song from the music cards, sent with or instead of the recording. */
  songId?: string;
  songTitle?: string;
  // Text the recipient that a gift is coming (with the message code and /scan link).
  notifyRecipient?: boolean;
};

export const giftStorageKey = "little-moments-gifts";

export function isGiftRecord(value: unknown): value is GiftRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.recipient === "string" &&
    typeof record.note === "string" &&
    (record.password === undefined || typeof record.password === "string") &&
    typeof record.unlockAt === "string" &&
    Number.isFinite(Date.parse(record.unlockAt)) &&
    typeof record.mediaName === "string" &&
    (record.mediaType === "video" || record.mediaType === "audio" || record.mediaType === null) &&
    typeof record.mediaData === "string" &&
    (record.songId === undefined || typeof record.songId === "string") &&
    (record.songTitle === undefined || typeof record.songTitle === "string") &&
    (record.mediaType !== null || typeof record.songId === "string") &&
    (record.notifyRecipient === undefined || typeof record.notifyRecipient === "boolean")
  );
}

export function readGifts(): GiftRecord[] {
  const stored = window.localStorage.getItem(giftStorageKey);
  if (!stored) return [];
  const parsed: unknown = JSON.parse(stored);
  if (!Array.isArray(parsed) || !parsed.every(isGiftRecord)) {
    throw new Error("Saved gifts have an invalid format.");
  }
  return parsed;
}
