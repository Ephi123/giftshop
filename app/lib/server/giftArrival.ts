import { publicSiteUrl } from "../giftLink";

// Once the recipient confirms delivery with their code, they are told by SMS and Telegram what is
// waiting for them (a video, a voice message, a song, a note), and where to find out who sent it.

export type ArrivalInfo = {
  recipient_name: string; gift_id: string | null; message_code: string | null; media_type: string | null;
  has_song: boolean; has_note: boolean; recipient_code: string | null;
};

/** The "your gift has arrived" SMS and Telegram for the recipient; null when there's no link to send. */
export function arrivalMessage(order: ArrivalInfo, origin: string) {
  const name = order.recipient_name.trim().split(/\s+/)[0] || "there";
  const code = order.gift_id ? order.message_code : order.recipient_code;
  if (!code) return null;
  const path = `/m/${code}`;
  const link = `${publicSiteUrl(origin)}${path}`;
  if (order.gift_id) {
    // What the sender left them, without saying who: the gift page tells them.
    const parts = [
      order.media_type === "video" ? "a video message" : order.media_type === "audio" ? "a voice message" : "",
      order.has_song ? "a song" : "",
      order.has_note ? "a note" : "",
    ].filter(Boolean);
    const partsAm = [
      order.media_type === "video" ? "የቪዲዮ መልእክት" : order.media_type === "audio" ? "የድምፅ መልእክት" : "",
      order.has_song ? "ሙዚቃ" : "",
      order.has_note ? "ማስታወሻ" : "",
    ].filter(Boolean);
    const what = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] || "a message";
    const whatAm = partsAm.join("፣ ") || "መልእክት";
    return {
      sms: `Mesob: Hi ${name}, your gift has arrived! There's ${what} waiting for you. Scan the QR code on the parcel, or open ${link} to see who sent it. We'll text you a code to open it.`,
      telegram: `Hi ${name}, your gift has arrived! There's ${what} waiting for you. Scan the QR code on the parcel, or open the link to see who sent it. We'll text you a code to open it.\n\nሰላም ${name}፣ ስጦታዎ ደርሷል! ${whatAm} ይጠብቅዎታል። በእሽጉ ላይ ያለውን QR ኮድ ይቃኙ ወይም ሊንኩን ከፍተው ማን እንደላከው ይመልከቱ።`,
      button: "Open my gift · ስጦታዬን ክፈት",
      path,
    };
  }
  return {
    sms: `Mesob: Hi ${name}, your gift has arrived! Open ${link} to see who sent it with love.`,
    telegram: `Hi ${name}, your gift has arrived! Open the link to see who sent it with love.\n\nሰላም ${name}፣ ስጦታዎ ደርሷል! ማን በፍቅር እንደላከው ለማየት ሊንኩን ይክፈቱ።`,
    button: "Who sent it? · ማን ላከው?",
    path,
  };
}
