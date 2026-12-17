import { NextResponse } from "next/server";
import { checkMusicCategory } from "../../../lib/musicCards";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { listMusicCategories } from "../../../lib/server/musicCards";
import { isUuid } from "../../../lib/services";

// PATCH { move: "up" | "down" } swaps the category with its neighbour; PATCH { name, nameAm }
// renames it. DELETE removes it; its songs stay, without a category.

type Context = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Category not found." }, { status: 404 });
const failed = (error: unknown) => {
  console.error("[mesbo] Music category could not be changed:", error instanceof Error ? error.message : error);
  return NextResponse.json({ error: "The category could not be saved." }, { status: 500 });
};

export async function PATCH(request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  try {
    await ensureSchema();
    if (body?.move === "up" || body?.move === "down") {
      const ids = (await listMusicCategories()).map((category) => category.id);
      const at = ids.indexOf(id.toLowerCase());
      if (at < 0) return notFound();
      const to = body.move === "up" ? at - 1 : at + 1;
      if (to >= 0 && to < ids.length) [ids[at], ids[to]] = [ids[to], ids[at]];
      await getDb().query(
        "UPDATE music_categories SET sort_order = ordered.place * 10 FROM unnest($1::uuid[]) WITH ORDINALITY AS ordered(id, place) WHERE music_categories.id = ordered.id",
        [ids],
      );
      return NextResponse.json({ moved: true });
    }
    const checked = checkMusicCategory(body);
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    const { name, nameAm } = checked.category;
    const taken = await getDb().query("SELECT 1 FROM music_categories WHERE lower(name) = lower($1) AND id <> $2", [name, id]);
    if (taken.rowCount) return NextResponse.json({ error: "There is already a category with this name." }, { status: 409 });
    const result = await getDb().query("UPDATE music_categories SET name = $2, name_am = $3 WHERE id = $1", [id, name, nameAm]);
    return result.rowCount ? NextResponse.json({ saved: true }) : notFound();
  } catch (error) {
    return failed(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  try {
    await ensureSchema();
    const result = await getDb().query("DELETE FROM music_categories WHERE id = $1", [id]);
    return result.rowCount ? NextResponse.json({ deleted: true }) : notFound();
  } catch (error) {
    return failed(error);
  }
}
