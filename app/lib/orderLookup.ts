import { normalizeGiftCode } from "./giftCode";
import { codeToGiftId } from "./giftLink";
import type { ShopOrder } from "./shop";

// Admin's parcel scanner: which order a scanned QR (or a typed code) belongs to. It understands what
// Mesob prints and sends: the gift's short link (/g/…), its long link (/gift/…), the message code
// (/m/… or typed, like K7QM-3XHP), the tracking link (/account?order=…), and order or tracking
// numbers typed by hand.

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ScanResult =
  | { kind: "found"; order: ShopOrder }
  /** A Mesob code, but the order isn't in this admin's list (another city, or not loaded). */
  | { kind: "missing" }
  /** Not something Mesob prints. */
  | { kind: "unknown" };

const same = (a: string | undefined, b: string) => Boolean(a) && a!.toLowerCase() === b.toLowerCase();

export function findScannedOrder(text: string, orders: ShopOrder[]): ScanResult {
  const value = text.trim();
  if (!value) return { kind: "unknown" };
  const byGift = (giftId: string) => orders.find((order) => same(order.giftId, giftId) || same(order.gift?.id, giftId));
  const result = (order: ShopOrder | undefined): ScanResult => (order ? { kind: "found", order } : { kind: "missing" });

  // Typed by hand: an order number, a tracking number, or a gift message code.
  const typed = orders.find((order) => same(order.orderNumber, value) || same(order.trackingNumber, value));
  if (typed) return { kind: "found", order: typed };
  if (/^MB-/i.test(value)) return { kind: "missing" };
  const messageCode = normalizeGiftCode(value);
  if (messageCode) return result(orders.find((order) => normalizeGiftCode(order.giftMessageCode || "") === messageCode));

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { kind: "unknown" };
  }
  if (!/^https?:$/.test(url.protocol)) return { kind: "unknown" };
  const path = url.pathname.replace(/\/+$/, "");
  const short = path.match(/^\/g\/([0-9A-Za-z]{1,22})$/)?.[1];
  if (short) {
    const giftId = codeToGiftId(short);
    return giftId ? result(byGift(giftId)) : { kind: "unknown" };
  }
  const long = path.match(/^\/gift\/([^/]+)$/)?.[1];
  if (long && uuid.test(long)) return result(byGift(long));
  const message = path.match(/^\/m\/([0-9A-Za-z-]{8,9})$/)?.[1];
  const code = message ? normalizeGiftCode(message) : null;
  if (code) return result(orders.find((order) => normalizeGiftCode(order.giftMessageCode || "") === code));
  const orderId = path === "/account" || path === "/account/orders" ? url.searchParams.get("order") || "" : "";
  if (uuid.test(orderId)) return result(orders.find((order) => order.id === orderId));
  return { kind: "unknown" };
}
