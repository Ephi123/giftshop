import { createHash } from "node:crypto";
import { priceUnitLabel } from "../units";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { publicSiteUrl } from "../giftLink";
import { getTranslator } from "../i18n/server";
import { isVideoSource } from "../productMedia";
import { isUuid } from "../services";
import { sharePath, sharePicturePath, type ShareKind } from "../share";
import { formatPrice } from "../shop";
import { ensureSchema, getDb } from "./db";
import { loadActiveSale } from "./holidaySale";
import { mapProductForShop, productSelectQuery } from "./products";
import { loadBookableService } from "./services";
import { readFile, storedKeyOf } from "./storage";

// What a shared link shows on Telegram, WhatsApp, Facebook…: the name, price, description and
// picture of a product or service customers can open now.

type Shared = { name: string; price: number; /** "per kg"… or "". */ perKg: string; description: string; picture: string | null };

export async function loadShared(kind: ShareKind, id: string, color?: string): Promise<Shared | null> {
  if (!isUuid(id)) return null;
  await ensureSchema();
  // A video can't be a link's picture.
  const firstPhoto = (sources: (string | undefined)[]) => sources.find((source) => source && !isVideoSource(source)) ?? null;
  if (kind === "service") {
    const service = await loadBookableService(id);
    return service && { name: service.name, price: service.price, perKg: "", description: service.description, picture: firstPhoto(service.images) };
  }
  const result = await getDb().query<Record<string, unknown>>(`${productSelectQuery} WHERE p.id = $1 AND p.is_active = true`, [id]);
  if (!result.rows[0]) return null;
  const product = mapProductForShop(result.rows[0], await loadActiveSale());
  const colors = product.colors || [];
  const ofColor = colors.find((option) => option.name === color)?.images || [];
  return {
    name: product.name, price: product.price, perKg: priceUnitLabel(product), description: product.description,
    picture: firstPhoto([...ofColor, product.image, ...(product.gallery || []), ...colors.flatMap((option) => option.images || [])]),
  };
}

/** A photo's bytes when it is ours; null for a web link. */
async function photoBytes(source: string): Promise<Buffer | null> {
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(source)) return Buffer.from(source.slice(source.indexOf(",") + 1), "base64");
  const key = storedKeyOf(source);
  if (key) return readFile("public", key);
  // An uploaded GIF: its first picture is used.
  const file = await getDb().query<{ data: Buffer | null; storage_key: string | null }>("SELECT data, storage_key FROM product_media WHERE path = $1", [source]);
  const row = file.rows[0];
  return row?.data ?? (row?.storage_key ? readFile("public", row.storage_key) : null);
}

const fingerprint = (source: string) => createHash("sha256").update(source).digest("hex");

// The latest pictures stay ready: social networks don't wait long for one.
const KEPT = 60;
const globalForShares = globalThis as typeof globalThis & { mesboShareJpegs?: Map<string, Promise<Buffer | null>> };
const ready = (globalForShares.mesboShareJpegs ??= new Map());

/** A photo of ours as a JPEG social networks can show; null for a web link. */
export function shareJpeg(source: string): Promise<Buffer | null> {
  const key = fingerprint(source);
  const kept = ready.get(key);
  if (kept) return kept;
  const made = (async () => {
    const bytes = await photoBytes(source);
    if (!bytes) return null;
    const { default: sharp } = await import("sharp");
    // WhatsApp skips pictures over about 600 KB.
    return sharp(bytes).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
  })();
  ready.set(key, made);
  made.catch(() => ready.delete(key));
  if (ready.size > KEPT) ready.delete(ready.keys().next().value as string);
  return made;
}

/** The page's title and link preview. */
export async function shareMetadata(kind: ShareKind, id: string, color?: string): Promise<Metadata> {
  try {
    const shared = await loadShared(kind, id, color);
    if (!shared) return {};
    // Whoever reads the preview asks for the picture next.
    if (shared.picture) void shareJpeg(shared.picture).catch(() => undefined);
    const t = await getTranslator();
    const asked = await headers();
    const host = asked.get("x-forwarded-host") || asked.get("host") || "localhost:3000";
    const origin = publicSiteUrl(`${asked.get("x-forwarded-proto") || "http"}://${host}`);
    const title = `${t(shared.name)} · Mesob`;
    const text = t(shared.description).replace(/\s+/g, " ").trim();
    const description = `${formatPrice(shared.price)}${shared.perKg ? ` ${t(shared.perKg)}` : ""} · ${text.length > 150 ? `${text.slice(0, 149).trimEnd()}…` : text}`;
    const url = `${origin}${sharePath(kind, id, color)}`;
    // A new picture gets a new address, because social networks keep the old one.
    const version = fingerprint(shared.picture || "").slice(0, 10);
    const picture = `${origin}${sharePicturePath(kind, id, color)}${color ? "&" : "?"}v=${version}`;
    return {
      title, description,
      openGraph: { title, description, url, siteName: "Mesob", type: "website", ...(shared.picture ? { images: [{ url: picture, alt: t(shared.name) }] } : {}) },
      twitter: { card: shared.picture ? "summary_large_image" : "summary", title, description, ...(shared.picture ? { images: [picture] } : {}) },
    };
  } catch (error) {
    console.error("[mesbo] Link preview could not be made:", error instanceof Error ? error.message : error);
    return {}; // The page itself says what is wrong.
  }
}
