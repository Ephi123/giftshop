import { randomUUID } from "node:crypto";
import { AwsClient } from "aws4fetch";

// Files (videos, voice notes, songs, photos, papers, receipts) live in Cloudflare R2 when it is
// set up, and in Postgres otherwise (so a computer without the keys still works).
//
// Two buckets:
// - public: product and service photos, product GIFs and videos, songs, profile pictures. Anyone
//   may see these, so they are served straight from R2_PUBLIC_URL and cached by browsers.
// - private: gift messages, thank-you replies, owners' papers and withdrawal receipts. The app
//   checks who is asking, then sends them to a link that works for a few minutes only.
//
// Settings (.env): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_BUCKET,
// R2_PRIVATE_BUCKET, R2_PUBLIC_URL (the public bucket's r2.dev address or your own domain).

export type Bucket = "public" | "private";

type Settings = { client: AwsClient; endpoint: string; buckets: Record<Bucket, string>; publicUrl: string };

let cached: Settings | null | undefined;

function settings(): Settings | null {
  if (cached !== undefined) return cached;
  const account = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const publicBucket = process.env.R2_PUBLIC_BUCKET?.trim();
  const privateBucket = process.env.R2_PRIVATE_BUCKET?.trim();
  const publicUrl = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (!account || !accessKeyId || !secretAccessKey || !publicBucket || !privateBucket || !publicUrl) {
    cached = null;
    return cached;
  }
  cached = {
    client: new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto" }),
    endpoint: `https://${account}.r2.cloudflarestorage.com`,
    buckets: { public: publicBucket, private: privateBucket },
    publicUrl,
  };
  return cached;
}

/** Whether new files go to R2. */
export const storageEnabled = () => settings() !== null;

const objectUrl = (config: Settings, bucket: Bucket, key: string) =>
  `${config.endpoint}/${config.buckets[bucket]}/${key.split("/").map(encodeURIComponent).join("/")}`;

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
  "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/aac": "aac",
  "application/pdf": "pdf",
};

/** A new, unguessable key in a folder: "gifts/2f1c….mp4". */
export function newKey(folder: string, contentType: string): string {
  const extension = extensions[contentType.split(";")[0].trim().toLowerCase()] || "bin";
  return `${folder}/${randomUUID()}.${extension}`;
}

/** Saves a file and returns its key. Throws if R2 isn't set up or refuses it. */
export async function putFile(bucket: Bucket, key: string, body: Uint8Array, contentType: string): Promise<string> {
  const config = settings();
  if (!config) throw new Error("Cloud storage is not set up.");
  const bytes = new Uint8Array(body);
  const signed = await config.client.sign(objectUrl(config, bucket, key), {
    method: "PUT",
    body: bytes,
    headers: {
      "Content-Type": contentType,
      // A key never gets new content: a new upload gets a new key.
      ...(bucket === "public" ? { "Cache-Control": "public, max-age=31536000, immutable" } : {}),
    },
  });
  // Sent with the bytes themselves, not the signed Request: inside Next.js a Request's body is
  // passed on as a stream with no length, and R2 refuses that (411 Length Required).
  const headers = new Headers(signed.headers);
  headers.set("Content-Length", String(bytes.byteLength));
  const response = await fetch(signed.url, { method: "PUT", headers, body: bytes, cache: "no-store" });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).match(/<Code>([^<]+)<\/Code>/)?.[1];
    throw new Error(`Cloud storage refused the file (${response.status}${detail ? ` ${detail}` : ""}).`);
  }
  return key;
}

/** Reads a whole file (for the ID check, which sends it to Gemini). */
export async function readFile(bucket: Bucket, key: string): Promise<Buffer> {
  const config = settings();
  if (!config) throw new Error("Cloud storage is not set up.");
  const response = await config.client.fetch(objectUrl(config, bucket, key));
  if (!response.ok) throw new Error(`Cloud storage could not read the file (${response.status}).`);
  return Buffer.from(await response.arrayBuffer());
}

/** Removes a file; a file that is already gone is fine. */
export async function deleteFile(bucket: Bucket, key: string): Promise<void> {
  const config = settings();
  if (!config) return;
  const response = await config.client.fetch(objectUrl(config, bucket, key), { method: "DELETE" });
  if (!response.ok && response.status !== 404) throw new Error(`Cloud storage could not remove the file (${response.status}).`);
}

/** The address anyone can open, for a file in the public bucket. */
export function publicFileUrl(key: string): string {
  const config = settings();
  if (!config) throw new Error("Cloud storage is not set up.");
  return `${config.publicUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

/** Whether an address is a file of ours in the public bucket (so a form may send it back). */
export function isPublicFileUrl(value: string): boolean {
  const base = settings()?.publicUrl;
  return Boolean(base && value.startsWith(`${base}/`) && /^[\w\-./%]+$/.test(value.slice(base.length + 1)));
}

type LinkOptions = {
  seconds?: number;
  contentType?: string;
  /** The file's name: shown in the browser under it, or saved under it with download. */
  fileName?: string;
  download?: boolean;
};

/** A link to a private file that works for a few minutes (15 unless seconds says otherwise). */
export async function privateFileUrl(key: string, options: LinkOptions = {}): Promise<string> {
  const config = settings();
  if (!config) throw new Error("Cloud storage is not set up.");
  const url = new URL(objectUrl(config, "private", key));
  url.searchParams.set("X-Amz-Expires", String(options.seconds ?? 15 * 60));
  if (options.fileName) {
    url.searchParams.set("response-content-disposition", `${options.download ? "attachment" : "inline"}; filename="${options.fileName.replace(/["\\\r\n]/g, "_")}"`);
  }
  if (options.contentType) url.searchParams.set("response-content-type", options.contentType);
  const signed = await config.client.sign(url, { method: "GET", aws: { signQuery: true } });
  return signed.url;
}

/** Sends the browser on to a private file, after the route has checked who is asking. */
export async function redirectToPrivateFile(key: string, options: LinkOptions = {}): Promise<Response> {
  return new Response(null, {
    status: 302,
    headers: { Location: await privateFileUrl(key, options), "Cache-Control": "private, no-store" },
  });
}

/**
 * A photo a form sent: a "data:image/…;base64," address is saved to the public bucket and its
 * public address returned. Anything else (a web link, one of our addresses) comes back as it was,
 * and so does everything when R2 isn't set up.
 */
export async function storePhoto(source: string, folder: string): Promise<string> {
  if (!storageEnabled()) return source;
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+=*)$/.exec(source);
  if (!match) return source;
  const key = await putFile("public", newKey(folder, match[1]), Buffer.from(match[2], "base64"), match[1]);
  return publicFileUrl(key);
}

/** storePhoto for a list, keeping the order. */
export const storePhotos = (sources: string[], folder: string) => Promise.all(sources.map((source) => storePhoto(source, folder)));

/** The key of one of our public files from its address, or null for anything else. */
export function storedKeyOf(address: string): string | null {
  const base = settings()?.publicUrl;
  if (!base || !isPublicFileUrl(address)) return null;
  return decodeURIComponent(address.slice(base.length + 1));
}
