import { tKey } from "./i18n";

// Trust between customers, owners and Mesob: shop owners' papers (a business licence and a
// national ID), buyers' ratings of shop owners' products, and customers' reports on a shop
// owner or service owner they bought from. Used by the pages and again by the server.

export const trustLimits = {
  details: { min: 10, max: 1000 },
  note: { min: 5, max: 500 },
  review: 500,
  /** Characters of the data URL: a photo is made smaller first, a PDF is sent as it is. */
  photo: 1_500_000,
  pdf: 4_000_000,
} as const;

export const reportReasons = [
  { id: "not-as-described", label: tKey("It wasn't what was shown or described") },
  { id: "poor-quality", label: tKey("Poor quality, or it came broken") },
  { id: "not-delivered", label: tKey("It never came, or the service didn't happen") },
  { id: "rude-or-unsafe", label: tKey("Rude, unsafe or unfair treatment") },
  { id: "fraud", label: tKey("Fake, or a scam") },
  { id: "other", label: tKey("Something else") },
] as const;

export type ReportReason = (typeof reportReasons)[number]["id"];
export type ReportAction = "none" | "warned" | "hidden" | "suspended";
export type DocumentKind = "licence" | "national_id";
export type DocumentsStatus = "missing" | "waiting" | "approved" | "not-approved";

export const documentKinds: { id: DocumentKind; label: string; hint: string }[] = [
  { id: "licence", label: tKey("Business licence"), hint: tKey("Your trade licence, clear and readable.") },
  { id: "national_id", label: tKey("National ID"), hint: tKey("The front of your Ethiopian national ID (Fayda) or kebele ID.") },
];

export const reasonLabel = (reason: string) => reportReasons.find((item) => item.id === reason)?.label ?? reason;

/** A shop owner or service owner in one of the customer's orders: rate what came, or report them. */
export type OrderSeller = {
  ownerId: string;
  kind: "shop" | "service";
  businessName: string;
  /** Their public page, while the account exists. */
  pageId?: string;
  report?: { status: "open" | "closed"; action?: ReportAction; note?: string };
  /** Shop owners' products in the order, with the customer's rating of each. */
  products: { productId: string; name: string; stars?: number; text?: string; photos?: string[] }[];
  /** Mesob's own products in the order (nobody to report). */
  mesob?: boolean;
};

/** One owner's paper, without its contents. */
/** Google Gemini's first look at a national ID, for the admin; "unchecked" when it couldn't answer. */
export type AiIdCheck = {
  verdict: "looks-real" | "doubtful" | "not-an-id" | "unchecked";
  documentType: "fayda-national-id" | "kebele-id" | "passport" | "driving-licence" | "other-id" | "not-an-id";
  nameOnDocument: string;
  nameMatches: "yes" | "no" | "unreadable";
  signs: string[];
};
export type OwnerDocument = {
  kind: DocumentKind; fileName: string; contentType: "image/jpeg" | "application/pdf"; sizeBytes: number; uploadedAt: string;
  /** Admin only: the AI's opinion of a national ID, null while it hasn't answered. */
  ai?: AiIdCheck | null; aiCheckedAt?: string | null;
};
export type OwnerDocuments = { status: DocumentsStatus; note: string | null; documents: OwnerDocument[] };

export type AdminReport = {
  id: string;
  status: "open" | "closed";
  reason: ReportReason;
  details: string;
  createdAt: string;
  action: ReportAction | null;
  adminNote: string | null;
  decidedAt: string | null;
  owner: {
    id: string; kind: "shop" | "service"; businessName: string; name: string; phone: string | null; active: boolean;
    reports: number; openReports: number; rating: { average: number; count: number } | null;
  };
  reporter: { name: string; phone: string | null };
  order: { id: string; number: string; placedAt: string; status: string; about: string[] };
};

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function checkReport(value: unknown): { orderId: string; ownerId: string; reason: ReportReason; details: string } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const details = typeof raw.details === "string" ? raw.details.trim() : "";
  if (!isUuid(raw.orderId) || !isUuid(raw.ownerId)) return { error: "Open the order again and try again." };
  if (!reportReasons.some((item) => item.id === raw.reason)) return { error: "Choose what went wrong." };
  if (details.length < trustLimits.details.min || details.length > trustLimits.details.max) {
    return { error: "Tell Mesob what happened (10–1000 characters)." };
  }
  return { orderId: raw.orderId, ownerId: raw.ownerId, reason: raw.reason as ReportReason, details };
}

export const reviewPhotoLimit = 3;

export function checkRating(value: unknown): { orderId: string; productId: string; stars: number; text: string; photos: string[] } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const text = words(raw.text);
  if (!isUuid(raw.orderId) || !isUuid(raw.productId)) return { error: "Open the order again and try again." };
  if (typeof raw.stars !== "number" || !Number.isInteger(raw.stars) || raw.stars < 1 || raw.stars > 5) return { error: "Choose from 1 to 5 stars." };
  if (text.length > trustLimits.review) return { error: "Keep your words under 500 characters." };
  // New photos come as JPEG data URLs (made smaller in the browser); kept ones as they were saved.
  const photos = Array.isArray(raw.photos) ? raw.photos.filter((photo): photo is string => typeof photo === "string" && photo.length > 0) : [];
  if (photos.length > reviewPhotoLimit) return { error: "Add at most 3 photos." };
  if (photos.some((photo) => photo.length > trustLimits.photo)) return { error: "A photo is too large. Choose a smaller one." };
  if (photos.some((photo) => photo.startsWith("data:") && !/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(photo))) return { error: "A photo isn't valid. Choose another one." };
  return { orderId: raw.orderId, productId: raw.productId, stars: raw.stars, text, photos };
}

/** A paper: a JPEG photo (made smaller in the browser) or a PDF, checked by its first bytes too. */
export type CheckedFile = { fileName: string; contentType: "image/jpeg" | "application/pdf"; base64: string };

/** A photo (JPEG) or a PDF sent as a data URL, checked by its first bytes and its size. */
export function checkFile(name: unknown, value: unknown): CheckedFile | { error: string } {
  const fileName = words(name).slice(0, 120) || "document";
  const data = typeof value === "string" ? value : "";
  const photo = /^data:image\/jpeg;base64,(\/9j\/[a-z0-9+/]+=*)$/i.exec(data);
  const pdf = /^data:application\/pdf;base64,(JVBER[a-z0-9+/]+=*)$/i.exec(data);
  if (photo) {
    if (data.length > trustLimits.photo) return { error: "The photo is too large. Take it again a little further away." };
    return { fileName, contentType: "image/jpeg", base64: photo[1] };
  }
  if (pdf) {
    if (data.length > trustLimits.pdf) return { error: "The PDF is too large: send one under 3 MB, or a photo instead." };
    return { fileName, contentType: "application/pdf", base64: pdf[1] };
  }
  return { error: "Send a photo (JPEG, PNG…) or a PDF." };
}

export function checkDocument(value: unknown): ({ kind: DocumentKind } & CheckedFile) | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (raw.kind !== "licence" && raw.kind !== "national_id") return { error: "Choose which paper this is." };
  const file = checkFile(raw.fileName, raw.data);
  return "error" in file ? file : { kind: raw.kind, ...file };
}

export function checkNote(value: unknown): string | null {
  const note = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return note.length >= trustLimits.note.min && note.length <= trustLimits.note.max ? note : null;
}
