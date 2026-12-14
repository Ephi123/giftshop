import { NextResponse } from "next/server";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { mapWordCard, wordCardColumns } from "../../lib/server/wordCards";
import { validateWordCard } from "../../lib/wordCards";

// GET: the cards shown on the shop (anyone). GET ?admin=1: every card, hidden ones
// too (admins). POST: add a card (admins); it goes to the end of the list.

export async function GET(request: Request) {
  const adminView = new URL(request.url).searchParams.get("admin") === "1";
  if (adminView) {
    const access = await requireAdmin("catalog");
    if (!access.ok) return access.response;
  }
  try {
    await ensureSchema();
    const result = await getDb().query(
      `SELECT ${wordCardColumns} FROM word_cards ${adminView ? "" : "WHERE is_active"} ORDER BY sort_order, created_at`,
    );
    return NextResponse.json(result.rows.map((row) => mapWordCard(row as Record<string, unknown>)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "The word cards could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Card data must be valid JSON." }, { status: 400 });
  }
  const checked = validateWordCard(input);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const card = checked.card;
  try {
    await ensureSchema();
    const result = await getDb().query(
      `INSERT INTO word_cards (symbol, word, sound, meaning_en, meaning_am, occasion_en, occasion_am, note, gloss, colour, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, (SELECT COALESCE(MAX(sort_order), 0) + 10 FROM word_cards))
       RETURNING ${wordCardColumns}`,
      [card.symbol, card.word, card.sound, card.meaningEn, card.meaningAm, card.occasionEn, card.occasionAm,
        card.note, card.gloss, card.colour, card.active],
    );
    return NextResponse.json(mapWordCard(result.rows[0] as Record<string, unknown>), { status: 201 });
  } catch {
    return NextResponse.json({ error: "The card could not be saved." }, { status: 500 });
  }
}
