import { NextResponse } from "next/server";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { loadActiveSale } from "../../lib/server/holidaySale";
import { loadPackages, parsePackageInput, savePackageItems } from "../../lib/server/packages";
import { storePhoto } from "../../lib/server/storage";

// GET: packages on sale (anyone), with their products' current prices and stock.
// GET ?admin=1: every package of Mesob's, hidden ones too (admins; shop owners' are in Admin → Shop owners). POST: add a package (admins).

export async function GET(request: Request) {
  const adminView = new URL(request.url).searchParams.get("admin") === "1";
  if (adminView) {
    const access = await requireAdmin("catalog");
    if (!access.ok) return access.response;
  }
  try {
    await ensureSchema();
    const packages = await loadPackages(getDb(), adminView ? { admin: true, owner: "mesob" } : { sale: await loadActiveSale() });
    // The shop only shows packages that still have products in them.
    const shown = adminView ? packages : packages.filter((pkg) => pkg.items.length > 0).map(({ orderCount: _count, ...pkg }) => pkg);
    return NextResponse.json(shown, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The packages could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send the package as JSON." }, { status: 400 });
  }
  await ensureSchema();
  const client = await getDb().connect();
  try {
    const checked = await parsePackageInput(client, body);
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    const input = checked.input;
    await client.query("BEGIN");
    const created = await client.query<{ id: string }>(
      `INSERT INTO packages (name, description, image_url, tag, price, allow_budget, is_active, gift_fit, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT COALESCE(max(sort_order), 0) + 10 FROM packages))
       RETURNING id::text`,
      [input.name, input.description, await storePhoto(input.image, "packages"), input.tag || null, input.price, input.allowBudget, input.active, input.fit],
    );
    const id = created.rows[0].id;
    await savePackageItems(client, id, input.items);
    await client.query("COMMIT");
    const [saved] = await loadPackages(getDb(), { admin: true, ids: [id] });
    return NextResponse.json(saved, { status: 201 });
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    return NextResponse.json({ error: "The package could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}
