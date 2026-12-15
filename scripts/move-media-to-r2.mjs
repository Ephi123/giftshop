// Moves files that are still kept in Postgres to Cloudflare R2 (see app/lib/server/storage.ts).
// Usage: node scripts/move-media-to-r2.mjs            moves everything
//        node scripts/move-media-to-r2.mjs --dry-run  only counts what would move
// Uses DATABASE_URL, DATABASE_SSL and the R2_* settings in .env.local (or .env). Safe to run
// again: what has moved already is skipped, and each file is moved on its own, so stopping
// halfway loses nothing. Back up the database first.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
import { AwsClient } from "aws4fetch";

for (const file of [".env.local", ".env"]) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const dryRun = process.argv.includes("--dry-run");
const env = (name) => {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`${name} is missing from .env.local.`);
    process.exit(1);
  }
  return value;
};
const account = env("R2_ACCOUNT_ID");
const buckets = { public: env("R2_PUBLIC_BUCKET"), private: env("R2_PRIVATE_BUCKET") };
const publicUrl = env("R2_PUBLIC_URL").replace(/\/+$/, "");
const r2 = new AwsClient({ accessKeyId: env("R2_ACCESS_KEY_ID"), secretAccessKey: env("R2_SECRET_ACCESS_KEY"), service: "s3", region: "auto" });
const db = new pg.Pool({
  connectionString: env("DATABASE_URL"),
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  max: 2,
});

const extensions = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
  "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/aac": "aac",
  "application/pdf": "pdf",
};
const newKey = (folder, contentType) => `${folder}/${randomUUID()}.${extensions[String(contentType).split(";")[0].trim().toLowerCase()] || "bin"}`;

async function put(bucket, key, body, contentType) {
  const response = await r2.fetch(`https://${account}.r2.cloudflarestorage.com/${buckets[bucket]}/${key}`, {
    method: "PUT",
    body: new Uint8Array(body),
    headers: { "Content-Type": contentType, ...(bucket === "public" ? { "Cache-Control": "public, max-age=31536000, immutable" } : {}) },
  });
  if (!response.ok) throw new Error(`R2 refused ${key}: ${response.status} ${await response.text()}`);
  return key;
}

const moved = {};
const count = (what) => { moved[what] = (moved[what] || 0) + 1; };

/** Moves one kind of file kept in a column: rows are read one at a time. */
async function moveColumn({ what, table, idColumn = "id", dataColumn, typeColumn, keyColumn, bucket, folder, isBase64, extraWhere = "" }) {
  const ids = await db.query(`SELECT ${idColumn}::text AS id FROM ${table} WHERE ${dataColumn} IS NOT NULL ${extraWhere}`);
  console.log(`${what}: ${ids.rowCount} to move`);
  if (dryRun) return;
  for (const { id } of ids.rows) {
    const row = (await db.query(`SELECT ${dataColumn} AS data, ${typeColumn} AS type FROM ${table} WHERE ${idColumn}::text = $1 AND ${dataColumn} IS NOT NULL`, [id])).rows[0];
    if (!row) continue;
    const body = isBase64 ? Buffer.from(row.data, "base64") : row.data;
    const key = await put(bucket, newKey(folder, row.type), body, row.type);
    await db.query(`UPDATE ${table} SET ${keyColumn} = $2, ${dataColumn} = NULL WHERE ${idColumn}::text = $1`, [id, key]);
    count(what);
  }
}

// Photos kept as "data:image/…;base64,…" text: each becomes a public address. The same photo
// (a product's, copied into every order of it) is uploaded once.
const photoUrls = new Map();
async function photoUrl(source, folder) {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+=*)$/.exec(source || "");
  if (!match) return source;
  const hash = createHash("sha256").update(source).digest("hex");
  if (!photoUrls.has(hash)) {
    const key = await put("public", newKey(folder, match[1]), Buffer.from(match[2], "base64"), match[1]);
    photoUrls.set(hash, `${publicUrl}/${key}`);
  }
  return photoUrls.get(hash);
}

async function movePhotos({ what, table, idColumn = "id", column, folder, array = false }) {
  const ids = await db.query(
    array
      ? `SELECT ${idColumn}::text AS id FROM ${table} WHERE EXISTS (SELECT 1 FROM unnest(${column}) image WHERE image LIKE 'data:image/%')`
      : `SELECT ${idColumn}::text AS id FROM ${table} WHERE ${column} LIKE 'data:image/%'`,
  );
  console.log(`${what}: ${ids.rowCount} to move`);
  if (dryRun) return;
  for (const { id } of ids.rows) {
    const row = (await db.query(`SELECT ${column} AS value FROM ${table} WHERE ${idColumn}::text = $1`, [id])).rows[0];
    if (!row) continue;
    const value = array ? await Promise.all(row.value.map((image) => photoUrl(image, folder))) : await photoUrl(row.value, folder);
    await db.query(`UPDATE ${table} SET ${column} = $2 WHERE ${idColumn}::text = $1`, [id, value]);
    count(what);
  }
}

try {
  console.log(dryRun ? "Counting what would move (nothing is changed)…" : "Moving files to Cloudflare R2…");
  // Private: only shown after the app checks who is asking.
  await moveColumn({ what: "Gift recordings", table: "gifts", dataColumn: "media_data_base64", typeColumn: "media_content_type", keyColumn: "media_storage_key", bucket: "private", folder: "gifts", isBase64: true });
  await moveColumn({ what: "Thank-you recordings", table: "gift_replies", dataColumn: "media_data_base64", typeColumn: "media_content_type", keyColumn: "media_storage_key", bucket: "private", folder: "replies", isBase64: true });
  await moveColumn({ what: "Owners' papers", table: "owner_documents", idColumn: "owner_id::text || ':' || kind", dataColumn: "data_base64", typeColumn: "content_type", keyColumn: "storage_key", bucket: "private", folder: "papers", isBase64: true });
  await moveColumn({ what: "Withdrawal bills", table: "shop_withdrawals", dataColumn: "receipt_base64", typeColumn: "receipt_type", keyColumn: "receipt_storage_key", bucket: "private", folder: "receipts", isBase64: true });
  // Public: anyone may see these.
  await moveColumn({ what: "Songs", table: "music_cards", dataColumn: "audio_data", typeColumn: "audio_content_type", keyColumn: "audio_storage_key", bucket: "public", folder: "songs", isBase64: false });
  await moveColumn({ what: "Product GIFs and videos", table: "product_media", idColumn: "path", dataColumn: "data", typeColumn: "content_type", keyColumn: "storage_key", bucket: "public", folder: "product-media", isBase64: false });
  await movePhotos({ what: "Product photos", table: "product_images", column: "image_url", folder: "products" });
  await movePhotos({ what: "Package photos", table: "packages", column: "image_url", folder: "packages" });
  await movePhotos({ what: "Service photos", table: "services", column: "images", folder: "services", array: true });
  await movePhotos({ what: "Profile pictures", table: "app_users", column: "profile_image", folder: "profiles" });
  await movePhotos({ what: "Photos in past orders", table: "order_items", column: "image_reference", folder: "products" });
  if (!dryRun) {
    console.log("Done:", Object.keys(moved).length ? moved : "nothing needed moving.");
    console.log("To give the space back to the disk, run VACUUM FULL on these tables when the shop is quiet (it locks them while it runs).");
  }
} catch (error) {
  console.error("Stopped:", error instanceof Error ? error.message : error);
  console.error("What moved before this stays moved; run the script again to continue.");
  process.exitCode = 1;
} finally {
  await db.end();
}
