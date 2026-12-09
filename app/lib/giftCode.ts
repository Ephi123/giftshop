// Short "message code" for a gift, e.g. "K7QM-3XHP". The recipient gets it by
// SMS and it is printed under the QR card, so they can type it on /scan if the
// camera can't read the QR. The code only finds the gift: opening it still
// needs the recipient's phone and the gift password.

// No 0/O or 1/I, so it is easy to read aloud and type.
export const giftCodeAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function normalizeGiftCode(value: string): string | null {
  const code = value.toUpperCase().replace(/[\s-]/g, "");
  return /^[2-9A-HJ-NP-Z]{8}$/.test(code) ? code : null;
}

export function formatGiftCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}
