import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadActiveSale } from "../../../lib/server/holidaySale";
import { mapProductForShop, productSelectQuery } from "../../../lib/server/products";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Product not found." }, { status: 404 });
  }
  try {
    await ensureSchema();
    const result = await getDb().query(
      `${productSelectQuery} WHERE p.id = $1 AND p.is_active = true`,
      [id],
    );
    if (!result.rows[0]) {
      return NextResponse.json({ error: "Product not found." }, { status: 404 });
    }
    return NextResponse.json(mapProductForShop(result.rows[0] as Record<string, unknown>, await loadActiveSale()));
  } catch {
    return NextResponse.json({ error: "The product could not be loaded." }, { status: 500 });
  }
}
