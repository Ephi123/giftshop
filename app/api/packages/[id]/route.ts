import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadPackages, parsePackageInput, savePackageItems } from "../../../lib/server/packages";
import { storePhoto } from "../../../lib/server/storage";

// Admins only, and only Mesob's packages. PATCH { move: "up" | "down" } swaps the package with its neighbour;
// PATCH { active } shows or hides it; any other PATCH body replaces the package.
// DELETE removes it (orders that had it keep their own copy of its contents).

type Context = { params: Promise<{ id: string }> };
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export async function PATCH(request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isId(id)) return NextResponse.json({ error: "Package not found." }, { status: 404 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send the package as JSON." }, { status: 400 });
  }
  await ensureSchema();
  const fields = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const client = await getDb().connect();
  try {
    if (fields.move === "up" || fields.move === "down") {
      await client.query("BEGIN");
      const rows = await client.query<{ id: string }>("SELECT id::text FROM packages WHERE owner_id IS NULL ORDER BY sort_order, created_at FOR UPDATE");
      const ids = rows.rows.map((row) => row.id);
      const at = ids.indexOf(id);
      if (at < 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Package not found." }, { status: 404 });
      }
      const to = fields.move === "up" ? at - 1 : at + 1;
      if (to >= 0 && to < ids.length) [ids[at], ids[to]] = [ids[to], ids[at]];
      for (const [position, packageId] of ids.entries()) {
        await client.query("UPDATE packages SET sort_order = $2 WHERE id = $1", [packageId, (position + 1) * 10]);
      }
      await client.query("COMMIT");
      return NextResponse.json({ moved: true });
    }
    if (Object.keys(fields).length === 1 && typeof fields.active === "boolean") {
      const result = await client.query("UPDATE packages SET is_active = $2, updated_at = now() WHERE id = $1 AND owner_id IS NULL", [id, fields.active]);
      if (!result.rowCount) return NextResponse.json({ error: "Package not found." }, { status: 404 });
      const [saved] = await loadPackages(client, { admin: true, ids: [id] });
      return NextResponse.json(saved);
    }
    const checked = await parsePackageInput(client, body);
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    const input = checked.input;
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE packages SET name = $2, description = $3, image_url = $4, tag = $5, price = $6,
              allow_budget = $7, is_active = $8, gift_fit = COALESCE($9, gift_fit), updated_at = now()
        WHERE id = $1 AND owner_id IS NULL`,
      [id, input.name, input.description, await storePhoto(input.image, "packages"), input.tag || null, input.price, input.allowBudget, input.active, input.fit],
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Package not found." }, { status: 404 });
    }
    await savePackageItems(client, id, input.items);
    await client.query("COMMIT");
    const [saved] = await loadPackages(client, { admin: true, ids: [id] });
    return NextResponse.json(saved);
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    return NextResponse.json({ error: "The package could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE(_request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isId(id)) return NextResponse.json({ error: "Package not found." }, { status: 404 });
  try {
    await ensureSchema();
    const result = await getDb().query("DELETE FROM packages WHERE id = $1 AND owner_id IS NULL", [id]);
    if (!result.rowCount) return NextResponse.json({ error: "Package not found." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "The package could not be deleted." }, { status: 500 });
  }
}
