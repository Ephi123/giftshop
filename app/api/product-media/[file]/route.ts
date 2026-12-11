import { NextResponse } from "next/server";
import { isUploadedFile } from "../../../lib/productMedia";
import { ensureSchema, getDb } from "../../../lib/server/db";

// A product's GIF or video (anyone). Phones ask for videos in pieces, and iPhones
// refuse to play them otherwise; only the piece asked for is read from the database.

export async function GET(request: Request, context: { params: Promise<{ file: string }> }) {
  const path = `/api/product-media/${(await context.params).file}`;
  if (!isUploadedFile(path)) return NextResponse.json({ error: "File not found." }, { status: 404 });
  try {
    await ensureSchema();
    const db = getDb();
    const found = await db.query<{ content_type: string; size: number }>(
      "SELECT content_type, octet_length(data) AS size FROM product_media WHERE path = $1",
      [path],
    );
    const file = found.rows[0];
    if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });

    const headers: Record<string, string> = {
      "Content-Type": file.content_type,
      "Accept-Ranges": "bytes",
      // A file never changes: a new upload gets a new address.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    };
    let start = 0;
    let end = file.size - 1;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") || "");
    const partial = Boolean(range && (range[1] || range[2]));
    if (range && partial) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(end, Number(range[2]));
      } else {
        start = Math.max(0, file.size - Number(range[2])); // the last n bytes
      }
      if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
      headers["Content-Range"] = `bytes ${start}-${end}/${file.size}`;
    }
    const piece = await db.query<{ data: Buffer }>(
      "SELECT substring(data FROM $2 FOR $3) AS data FROM product_media WHERE path = $1",
      [path, start + 1, end - start + 1],
    );
    if (!piece.rows[0]) return NextResponse.json({ error: "File not found." }, { status: 404 });
    headers["Content-Length"] = String(end - start + 1);
    return new Response(new Uint8Array(piece.rows[0].data), { status: partial ? 206 : 200, headers });
  } catch {
    return NextResponse.json({ error: "The file could not be loaded." }, { status: 500 });
  }
}
