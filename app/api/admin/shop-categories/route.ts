import { NextResponse } from "next/server";
import { isUuid } from "../../../lib/services";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";

// Admin → Categories: the shop's categories (Mesob's products and shop owners' kinds of product).
// Admins of products or of shop owners manage them. Deleting one that is used moves its products
// and shop owners to another category first (moveTo), in one step.

/** Admins who look after products or shop owners. */
async function requireCategoryAdmin() {
  const catalog = await requireAdmin("catalog");
  return catalog.ok ? catalog : requireAdmin("shops");
}

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const checkName = (value: unknown) => {
  const name = words(value);
  return name.length >= 2 && name.length <= 40 ? name : null;
};
const badName = () => NextResponse.json({ error: "Enter the kind of product (2–40 characters)." }, { status: 400 });
const notFound = () => NextResponse.json({ error: "That kind of product no longer exists." }, { status: 404 });
const taken = (name: string) => NextResponse.json({ error: `There is already a kind called "${name}".` }, { status: 409 });

const readBody = async (request: Request) => {
  const body: unknown = await request.json().catch(() => null);
  return (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
};

/** The name of another kind with this name (any case), or "" when the name is free. */
async function nameTaken(name: string, exceptId?: string) {
  const result = await getDb().query<{ name: string }>(
    "SELECT name FROM categories WHERE lower(name) = lower($1) AND id::text <> COALESCE($2, '') LIMIT 1", [name, exceptId ?? null],
  );
  return result.rows[0]?.name ?? "";
}

export async function GET() {
  const access = await requireCategoryAdmin();
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    const result = await getDb().query(
      `SELECT categories.id::text AS id, categories.name,
              (SELECT count(*) FROM shop_owner_profiles WHERE category_id = categories.id)::int AS owners,
              (SELECT count(*) FROM products WHERE category_id = categories.id AND owner_id IS NOT NULL AND removed_at IS NULL)::int AS "ownerProducts",
              (SELECT count(*) FROM products WHERE category_id = categories.id AND owner_id IS NULL)::int AS "shopProducts",
              NOT EXISTS (SELECT 1 FROM products WHERE category_id = categories.id)
                AND NOT EXISTS (SELECT 1 FROM shop_owner_profiles WHERE category_id = categories.id) AS unused
         FROM categories ORDER BY lower(categories.name)`,
    );
    return NextResponse.json(result.rows, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Shop kinds could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The kinds of product could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireCategoryAdmin();
  if (!access.ok) return access.response;
  const name = checkName((await readBody(request)).name);
  if (!name) return badName();
  try {
    await ensureSchema();
    const existing = await nameTaken(name);
    if (existing) return taken(existing);
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "kind";
    // The slug only has to be unique; a name in Amharic gets "kind", then "kind-2"…
    const result = await getDb().query<{ id: string }>(
      `INSERT INTO categories (name, slug)
       SELECT $1, CASE WHEN n = 1 THEN $2 ELSE $2 || '-' || n END
         FROM generate_series(1, 500) n
        WHERE NOT EXISTS (SELECT 1 FROM categories WHERE slug = CASE WHEN n = 1 THEN $2 ELSE $2 || '-' || n END)
        ORDER BY n LIMIT 1
       RETURNING id::text`,
      [name, base],
    );
    if (!result.rows[0]) return NextResponse.json({ error: "Choose a different name." }, { status: 409 });
    return NextResponse.json({ id: result.rows[0].id, name }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return taken(name);
    console.error("[mesbo] Shop kind could not be added:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The kind of product could not be added." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireCategoryAdmin();
  if (!access.ok) return access.response;
  const body = await readBody(request);
  if (!isUuid(body.id)) return notFound();
  const name = checkName(body.name);
  if (!name) return badName();
  try {
    await ensureSchema();
    const existing = await nameTaken(name, body.id as string);
    if (existing) return taken(existing);
    const result = await getDb().query("UPDATE categories SET name = $2 WHERE id = $1", [body.id, name]);
    return result.rowCount ? NextResponse.json({ updated: true }) : notFound();
  } catch (error) {
    console.error("[mesbo] Shop kind could not be renamed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The kind of product could not be renamed." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const access = await requireCategoryAdmin();
  if (!access.ok) return access.response;
  const body = await readBody(request);
  if (!isUuid(body.id)) return notFound();
  const client = await getDb().connect();
  try {
    await ensureSchema();
    await client.query("BEGIN");
    // A used category: its products and shop owners go to another one first.
    if (body.moveTo !== undefined) {
      if (!isUuid(body.moveTo) || body.moveTo === body.id) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Choose another category for its products." }, { status: 400 });
      }
      const target = await client.query("SELECT 1 FROM categories WHERE id = $1", [body.moveTo]);
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "That category no longer exists. Choose another." }, { status: 400 });
      }
      await client.query("UPDATE products SET category_id = $2 WHERE category_id = $1", [body.id, body.moveTo]);
      await client.query("UPDATE shop_owner_profiles SET category_id = $2 WHERE category_id = $1", [body.id, body.moveTo]);
    }
    const result = await client.query(
      `DELETE FROM categories WHERE id = $1
          AND NOT EXISTS (SELECT 1 FROM products WHERE category_id = $1)
          AND NOT EXISTS (SELECT 1 FROM shop_owner_profiles WHERE category_id = $1)`,
      [body.id],
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      const exists = await getDb().query("SELECT 1 FROM categories WHERE id = $1", [body.id]);
      return exists.rowCount
        ? NextResponse.json({ error: "Products or shop owners use this category. Choose where they go, then delete it." }, { status: 409 })
        : notFound();
    }
    await client.query("UPDATE holiday_sale SET category_ids = array_remove(category_ids, $1::uuid)", [body.id]);
    await client.query("COMMIT");
    return NextResponse.json({ deleted: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if ((error as { code?: string }).code === "23503") {
      return NextResponse.json({ error: "Shop owners or products use this kind, so it can't be deleted. Rename it instead." }, { status: 409 });
    }
    console.error("[mesbo] Shop kind could not be deleted:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The kind of product could not be deleted." }, { status: 500 });
  } finally {
    client.release();
  }
}
