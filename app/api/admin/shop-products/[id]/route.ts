import { NextResponse } from "next/server";
import { notifyUser } from "../../../../lib/server/notify";
import { isUuid } from "../../../../lib/services";
import { requireAdmin } from "../../../../lib/server/access";
import { guardCity } from "../../../../lib/server/adminCities";
import { getDb } from "../../../../lib/server/db";
import { reviewShopProduct, syncShown } from "../../../../lib/server/shopOwners";

// Admin → Shop owners: approve a shop owner's product, send it back with a reason, or hide it.

type Body = { hidden?: unknown; approve?: unknown; notApproved?: unknown; version?: unknown };

const notFound = () => NextResponse.json({ error: "Product not found." }, { status: 404 });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("shops");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const outside = await guardCity(access.session, "product", id);
  if (outside) return outside;
  const body = await request.json().catch(() => null) as Body | null;
  if (!isUuid(id) || !body) return notFound();
  try {
    if (typeof body.hidden === "boolean") {
      const result = await getDb().query<{ owner_id: string; name: string }>(
        "UPDATE products SET hidden_by_admin = $2 WHERE id = $1 AND owner_id IS NOT NULL AND removed_at IS NULL RETURNING owner_id::text, name",
        [id, body.hidden],
      );
      if (!result.rows[0]) return notFound();
      await syncShown(getDb(), result.rows[0].owner_id, id);
      await notifyUser(result.rows[0].owner_id, "product_hidden", body.hidden
        ? `Mesob took ${result.rows[0].name} off the shop. Contact Mesob to ask why.`
        : `Mesob put ${result.rows[0].name} back on the shop.`);
      return NextResponse.json({ updated: true });
    }
    if (body.approve !== true && typeof body.notApproved !== "string") return notFound();
    const version = typeof body.version === "string" ? new Date(body.version) : null;
    if (!version || Number.isNaN(version.getTime())) return NextResponse.json({ error: "Open the product again." }, { status: 400 });
    const note = typeof body.notApproved === "string" ? body.notApproved.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (body.approve !== true && !note) return NextResponse.json({ error: "Tell the owner what to change." }, { status: 400 });
    const result = await reviewShopProduct(id, version, body.approve === true ? { approve: true } : { note });
    if (result === "missing") return notFound();
    if (result === "changed") return NextResponse.json({ error: "The owner changed this product just now. Look at it again." }, { status: 409 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    console.error("[mesbo] Shop product review could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The product could not be saved." }, { status: 500 });
  }
}
