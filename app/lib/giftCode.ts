// Short "message code" for a gift, e.g. "K7QM-3XHP". The recipient gets it by
// SMS link (/m/<code>) when the delivery person accepts the order, and it lets them
// confirm or change the delivery location. It does not open the gift: after delivery
// the recipient scans the QR on the parcel and we text a fresh 6-digit code for that.

// No 0/O or 1/I, so it is easy to read aloud and type.
export const giftCodeAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function normalizeGiftCode(value: string): string | null {
  const code = value.toUpperCase().replace(/[\s-]/g, "");
  return /^[2-9A-HJ-NP-Z]{8}$/.test(code) ? code : null;
}

export function formatGiftCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}
