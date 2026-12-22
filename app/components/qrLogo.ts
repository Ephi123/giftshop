/**
 * The Mesob logo in the middle of a QR code. The code uses the strongest error correction
 * ("H", up to 30% may be covered) and the logo covers about 5% of it, with the squares under
 * it cleared, so phones still read it easily.
 */
export const QR_LOGO_SRC = "/icon.svg";
export const QR_LOGO_SHARE = 0.22;

export function qrLogo(size: number) {
  const side = Math.round(size * QR_LOGO_SHARE);
  return { src: QR_LOGO_SRC, width: side, height: side, excavate: true };
}
