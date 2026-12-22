import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { productMediaLimits } from "../../lib/productMedia";
import { requireAdmin, requireRoles } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { checkProductMedia, productMediaTypes } from "../../lib/server/productMedia";
import { requireServiceOwner } from "../../lib/server/serviceOwnerAccess";
import { requireShopOwner } from "../../lib/server/shopOwners";
import { deleteFile, newKey, putFile, storageEnabled } from "../../lib/server/storage";

// POST: upload a GIF or short video (up to 45 seconds) for a product (admins and shop owners) or a
// service (service owners). The body is the file itself; the answer is the address to put in its pictures.

export async function POST(request: Request) {
  const signedIn = await requireRoles("admin", "shop_owner", "service_owner");
  if (!signedIn.ok) return signedIn.response;
  const isAdmin = signedIn.session.user.roles.includes("admin");
  // Someone who is several of these may upload as any.
  const owner = signedIn.session.user.roles.includes("shop_owner") ? await requireShopOwner() : null;
  const serviceOwner = !owner?.ok && signedIn.session.user.roles.includes("service_owner") ? await requireServiceOwner() : null;
  if (!owner?.ok && !serviceOwner?.ok) {
    const access = isAdmin || (!owner && !serviceOwner) ? await requireAdmin("catalog") : (owner ?? serviceOwner)!;
    if (!access.ok) return access.response;
  }
  if (Number(request.headers.get("content-length") || 0) > productMediaLimits.videoBytes) {
    return NextResponse.json({ error: `Videos can be up to ${productMediaLimits.videoBytes / 1024 / 1024} MB. Choose a shorter one.` }, { status: 413 });
  }
  try {
    const data = Buffer.from(await request.arrayBuffer());
    const checked = checkProductMedia(data);
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    await ensureSchema();
    const db = getDb();
    // Uploads nobody kept (a product form that was never saved, a replaced video).
    // Ordered items keep showing theirs.
    const removed = await db.query<{ storage_key: string | null }>(
      `DELETE FROM product_media media
        WHERE media.created_at < now() - interval '1 day'
          AND NOT EXISTS (SELECT 1 FROM product_images WHERE image_url = media.path)
          AND NOT EXISTS (SELECT 1 FROM products WHERE animation = media.path)
          AND NOT EXISTS (SELECT 1 FROM order_items WHERE image_reference = media.path)
          AND NOT EXISTS (SELECT 1 FROM packages WHERE image_url = media.path)
          AND NOT EXISTS (SELECT 1 FROM services WHERE media.path = ANY (services.images))
        RETURNING media.storage_key`,
    );
    for (const row of removed.rows) if (row.storage_key) await deleteFile("public", row.storage_key).catch(() => undefined);
    const path = `/api/product-media/${randomUUID()}.${checked.extension}`;
    // With Cloudflare R2 set up, the file goes there (public); the address stays the same and forwards to it.
    const contentType = productMediaTypes[checked.extension];
    const key = storageEnabled() ? await putFile("public", newKey("product-media", contentType), data, contentType) : null;
    await db.query(
      "INSERT INTO product_media (path, content_type, data, storage_key) VALUES ($1, $2, $3, $4)",
      [path, contentType, key ? null : data, key],
    );
    return NextResponse.json({ url: path }, { status: 201 });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("[mesbo] Product media could not be saved:", reason);
    // Admins see why (e.g. cloud storage refused the file).
    return NextResponse.json({ error: isAdmin ? `The file could not be uploaded (${reason.slice(0, 200)}). Please try again.` : "The file could not be uploaded. Please try again." }, { status: 500 });
  }
}
