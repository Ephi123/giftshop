// Short gift links for QR codes.
// A gift UUID (36 characters) is encoded as 22 base62 characters, so the QR
// holds a short URL like https://mesbo.et/g/3xK9…  Shorter data means a QR with
// fewer, larger squares, which any phone camera reads quickly, even printed small.

const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const base = BigInt(62);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function giftIdToCode(id: string): string {
  if (!uuidPattern.test(id)) throw new Error("Invalid gift id.");
  let value = BigInt(`0x${id.replace(/-/g, "")}`);
  let code = "";
  while (value > BigInt(0)) {
    code = alphabet[Number(value % base)] + code;
    value /= base;
  }
  return code.padStart(22, "0");
}

export function codeToGiftId(code: string): string | null {
  if (!/^[0-9A-Za-z]{1,22}$/.test(code)) return null;
  let value = BigInt(0);
  for (const character of code) value = value * base + BigInt(alphabet.indexOf(character));
  const hex = value.toString(16).padStart(32, "0");
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The public site address printed in QR codes. Set NEXT_PUBLIC_SITE_URL to your
 * real domain (https://…) so QR codes printed from any computer open on phones.
 */
export function publicSiteUrl(fallbackOrigin: string): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(configured) ? configured : fallbackOrigin.replace(/\/+$/, "");
}

export function giftShortUrl(id: string, fallbackOrigin: string): string {
  return `${publicSiteUrl(fallbackOrigin)}/g/${giftIdToCode(id)}`;
}
