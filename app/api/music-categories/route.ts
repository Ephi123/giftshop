import { NextResponse } from "next/server";
import { checkMusicCategory } from "../../lib/musicCards";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { listMusicCategories } from "../../lib/server/musicCards";

// The music categories the admin writes (Admin → Music cards). The shop gets a song's category
// with the song. GET: all of them, in order. POST { name, nameAm }: adds one at the end.

export async function GET() {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await listMusicCategories(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Music categories could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The categories could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const checked = checkMusicCategory(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    await ensureSchema();
    const added = await getDb().query<{ id: string }>(
      `INSERT INTO music_categories (name, name_am, sort_order)
       VALUES ($1, $2, (SELECT COALESCE(max(sort_order), 0) + 10 FROM music_categories)) ON CONFLICT DO NOTHING RETURNING id::text`,
      [checked.category.name, checked.category.nameAm],
    );
    if (!added.rows[0]) return NextResponse.json({ error: "There is already a category with this name." }, { status: 409 });
    return NextResponse.json({ id: added.rows[0].id, ...checked.category }, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Music category could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The category could not be saved." }, { status: 500 });
  }
}
