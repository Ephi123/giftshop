// Short "message code" for a gift, e.g. "K7QM-3XHP". The recipient gets it by
// SMS (it is printed on the QR card only when no SMS was sent). It is the key to
// the gift: the SMS link carries it, and after delivery the recipient types it to
// open the gift. Without it, the QR on the parcel only says a gift has arrived.

// No 0/O or 1/I, so it is easy to read aloud and type.
export const giftCodeAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function normalizeGiftCode(value: string): string | null {
  const code = value.toUpperCase().replace(/[\s-]/g, "");
  return /^[2-9A-HJ-NP-Z]{8}$/.test(code) ? code : null;
}

export function formatGiftCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}
