import { NextResponse } from "next/server";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { loadHolidaySale, loadPublicSale, loadSaleCatalog } from "../../lib/server/holidaySale";
import { siteOrigin } from "../../lib/server/payments";
import { loadAnnouncement } from "../../lib/server/saleAnnouncement";
import { validateHolidaySale, type HolidaySaleAdminData } from "../../lib/holidaySale";

// GET: the sale to show customers, or null (anyone). GET ?admin=1: the saved sale, the
// products to choose from and who was told (admins). PUT: change the sale (admins).
// DELETE: remove the sale (admins); orders already placed keep their price.

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: Request) {
  const adminView = new URL(request.url).searchParams.get("admin") === "1";
  if (adminView) {
    const access = await requireAdmin("settings");
    if (!access.ok) return access.response;
  }
  try {
    await ensureSchema();
    if (!adminView) return NextResponse.json(await loadPublicSale(), noStore);
    const [sale, catalog, announcement] = await Promise.all([loadHolidaySale(), loadSaleCatalog(), loadAnnouncement(siteOrigin(request))]);
    return NextResponse.json({ sale, catalog, announcement } satisfies HolidaySaleAdminData, noStore);
  } catch (error) {
    console.error("[mesbo] Loading the holiday sale failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The holiday sale could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "The holiday sale must be valid JSON." }, { status: 400 });
  }
  const checked = validateHolidaySale(input);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const { sale } = checked;
  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM holiday_sale FOR UPDATE");
    const before = await loadHolidaySale(client);
    await client.query(
      `INSERT INTO holiday_sale (id, name, name_am, percent, starts_on, ends_on, enabled, category_ids, excluded_product_ids, packages, greeting, greeting_am, template, custom_look)
       VALUES (true, $1, $2, $3, $4, $5, $6, $7::uuid[], $8::uuid[], $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO UPDATE
         SET name = $1, name_am = $2, percent = $3, starts_on = $4, ends_on = $5, enabled = $6,
             category_ids = $7::uuid[], excluded_product_ids = $8::uuid[], packages = $9, greeting = $10, greeting_am = $11, template = $12, custom_look = $13, updated_at = now()`,
      [sale.name, sale.nameAm, sale.percent, sale.startsOn, sale.endsOn, sale.enabled, sale.categoryIds, sale.excludedProductIds, sale.packages, sale.greeting, sale.greetingAm, sale.template, JSON.stringify(sale.custom)],
    );
    // What customers were told is no longer right, so they may be told again.
    if (before && (["name", "nameAm", "greeting", "greetingAm", "percent", "startsOn", "endsOn"] as const).some((field) => before[field] !== sale[field])) {
      await client.query("UPDATE holiday_sale SET notified_at = NULL, emailed_at = NULL, email_error = NULL");
      await client.query("DELETE FROM sale_email_queue");
    }
    await client.query("COMMIT");
    return NextResponse.json(sale);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Saving the holiday sale failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The holiday sale could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM holiday_sale");
    // Emails still waiting, and notifications nobody has read yet, are about a sale that is gone.
    await client.query("DELETE FROM sale_email_queue");
    await client.query("DELETE FROM user_notifications WHERE event_type = 'holiday_sale' AND read_at IS NULL");
    await client.query("COMMIT");
    return NextResponse.json({ deleted: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Deleting the holiday sale failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The holiday sale could not be deleted." }, { status: 500 });
  } finally {
    client.release();
  }
}
