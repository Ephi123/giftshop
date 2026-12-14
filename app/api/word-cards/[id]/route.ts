import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { mapWordCard, wordCardColumns } from "../../../lib/server/wordCards";
import { validateWordCard } from "../../../lib/wordCards";

// Admins only. PATCH { move: "up" | "down" } swaps the card with its neighbour;
// any other PATCH body replaces the card's contents. DELETE removes it.

type Context = { params: Promise<{ id: string }> };
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export async function PATCH(request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isId(id)) return NextResponse.json({ error: "Card not found." }, { status: 404 });
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Card data must be valid JSON." }, { status: 400 });
  }
  await ensureSchema();
  const db = getDb();

  const move = typeof input === "object" && input !== null ? (input as { move?: unknown }).move : undefined;
  if (move === "up" || move === "down") {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const cards = await client.query<{ id: string }>("SELECT id FROM word_cards ORDER BY sort_order, created_at FOR UPDATE");
      const ids = cards.rows.map((row) => row.id);
      const at = ids.indexOf(id);
      if (at < 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Card not found." }, { status: 404 });
      }
      const to = move === "up" ? at - 1 : at + 1;
      if (to >= 0 && to < ids.length) [ids[at], ids[to]] = [ids[to], ids[at]];
      // Renumber everything so equal or missing positions can't get stuck.
      for (const [position, cardId] of ids.entries()) {
        await client.query("UPDATE word_cards SET sort_order = $2 WHERE id = $1", [cardId, (position + 1) * 10]);
      }
      await client.query("COMMIT");
      return NextResponse.json({ moved: true });
    } catch {
      await client.query("ROLLBACK").catch(() => undefined);
      return NextResponse.json({ error: "The card could not be moved." }, { status: 500 });
    } finally {
      client.release();
    }
  }

  const checked = validateWordCard(input);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const card = checked.card;
  try {
    const result = await db.query(
      `UPDATE word_cards
          SET symbol = $2, word = $3, sound = $4, meaning_en = $5, meaning_am = $6, occasion_en = $7,
              occasion_am = $8, note = $9, gloss = $10, colour = $11, is_active = $12, updated_at = now()
        WHERE id = $1
        RETURNING ${wordCardColumns}`,
      [id, card.symbol, card.word, card.sound, card.meaningEn, card.meaningAm, card.occasionEn, card.occasionAm,
        card.note, card.gloss, card.colour, card.active],
    );
    if (!result.rows[0]) return NextResponse.json({ error: "Card not found." }, { status: 404 });
    return NextResponse.json(mapWordCard(result.rows[0] as Record<string, unknown>));
  } catch {
    return NextResponse.json({ error: "The card could not be saved." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isId(id)) return NextResponse.json({ error: "Card not found." }, { status: 404 });
  try {
    await ensureSchema();
    const result = await getDb().query("DELETE FROM word_cards WHERE id = $1", [id]);
    if (!result.rowCount) return NextResponse.json({ error: "Card not found." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "The card could not be deleted." }, { status: 500 });
  }
}
