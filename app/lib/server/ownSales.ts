import { NextResponse } from "next/server";
import { saleIsOn, todayInEthiopia, type ActiveSale } from "../holidaySale";
import { checkOwnerSale, type HomeSale, type HomeSaleChoice, type OwnerSale, type OwnerSaleState } from "../ownSale";
import { defaultCustomLook, isSaleTemplate, readCustomLook, type CustomLook, type SaleTemplate } from "../saleTemplates";
import type { SellerKind } from "../sellers";
import { getDb } from "./db";
import { loadActiveSale } from "./holidaySale";
import { loadPackages } from "./packages";
import { mapProductForShop, productSelectQuery } from "./products";
import { findSellers } from "./sellers";
import { listServices } from "./services";

// Shop and service owners' own sales, and the ones Mesob shows at the top of the home page.

const tables = {
  shop: { sales: "shop_owner_sales", items: "item_ids", profiles: "shop_owner_profiles" },
  service: { sales: "service_sales", items: "service_ids", profiles: "service_owner_profiles" },
} as const;

const saleColumns = (kind: SellerKind) => `sales.name, sales.name_am AS "nameAm", sales.percent, to_char(sales.starts_on, 'YYYY-MM-DD') AS "startsOn",
  to_char(sales.ends_on, 'YYYY-MM-DD') AS "endsOn", sales.enabled, sales.${tables[kind].items}::text[] AS "itemIds"`;

/** The owner's sale as they saved it, running or not. */
export async function loadOwnerSale(ownerId: string, kind: SellerKind): Promise<OwnerSaleState> {
  const result = await getDb().query<OwnerSale & { onHome: boolean }>(
    `SELECT ${saleColumns(kind)}, EXISTS (SELECT 1 FROM home_sales WHERE home_sales.owner_id = sales.owner_id AND kind = $2) AS "onHome"
       FROM ${tables[kind].sales} sales WHERE sales.owner_id = $1`,
    [ownerId, kind],
  );
  if (!result.rows[0]) return { sale: null, onHome: false };
  const { onHome, ...sale } = result.rows[0];
  return { sale, onHome };
}

const ownItems: Record<SellerKind, string> = {
  shop: "SELECT id FROM products WHERE owner_id = $1 AND removed_at IS NULL UNION ALL SELECT id FROM packages WHERE owner_id = $1",
  service: "SELECT id FROM services WHERE owner_id = $1 AND removed_at IS NULL",
};

/** Saves the owner's sale. Says what is wrong, or "". */
export async function saveOwnerSale(ownerId: string, kind: SellerKind, sale: OwnerSale): Promise<string> {
  const { sales, items, profiles } = tables[kind];
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    if (sale.itemIds.length) {
      const own = await client.query(`SELECT 1 FROM (${ownItems[kind]}) own WHERE id = ANY($2::uuid[])`, [ownerId, sale.itemIds]);
      if (own.rowCount !== sale.itemIds.length) {
        await client.query("ROLLBACK");
        return "Choose what is on sale again.";
      }
    }
    const before = await client.query<OwnerSale>(`SELECT ${saleColumns(kind)} FROM ${sales} sales WHERE sales.owner_id = $1 FOR UPDATE`, [ownerId]);
    await client.query(
      `INSERT INTO ${sales} (owner_id, name, name_am, percent, starts_on, ends_on, enabled, ${items})
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid[])
       ON CONFLICT (owner_id) DO UPDATE SET name = $2, name_am = $3, percent = $4, starts_on = $5, ends_on = $6, enabled = $7,
         ${items} = $8::uuid[], updated_at = now()`,
      [ownerId, sale.name, sale.nameAm, sale.percent, sale.startsOn, sale.endsOn, sale.enabled, sale.itemIds],
    );
    // Stopping or restarting it changes nothing Mesob looked at; anything else is a new sale to choose.
    const same = (other: OwnerSale | undefined) => other !== undefined
      && (["name", "nameAm", "percent", "startsOn", "endsOn"] as const).every((field) => other[field] === sale[field])
      && [...other.itemIds].sort().join() === [...sale.itemIds].sort().join();
    if (!same(before.rows[0])) {
      // A new or changed sale is news for customers again (from its first day).
      await client.query(`UPDATE ${sales} SET news_sent_at = NULL WHERE owner_id = $1`, [ownerId]);
      await client.query("DELETE FROM home_sales WHERE owner_id = $1 AND kind = $2", [ownerId, kind]);
      await client.query(
        `INSERT INTO user_notifications (recipient_role, event_type, message)
         SELECT 'admin', 'owner_sale_saved', business_name || $2 FROM ${profiles} WHERE user_id = $1`,
        [ownerId, ` offers a sale: ${sale.name}, ${sale.percent}% off. Show it at the top of the home page from Admin → Holiday sale.`],
      );
    }
    await client.query("COMMIT");
    return "";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const failed = (what: string, error: unknown) => {
  console.error(`[mesbo] ${what}:`, error instanceof Error ? error.message : error);
  return NextResponse.json({ error: "The sale could not be saved." }, { status: 500 });
};

/** PUT for an owner's sale (shops and services answer the same). */
export async function answerSaveSale(request: Request, ownerId: string, kind: SellerKind): Promise<NextResponse> {
  const checked = checkOwnerSale(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const problem = await saveOwnerSale(ownerId, kind, checked.sale);
    return problem ? NextResponse.json({ error: problem }, { status: 400 }) : NextResponse.json({ saved: true });
  } catch (error) {
    return failed("Owner's sale could not be saved", error);
  }
}

/** DELETE for an owner's sale; their usual prices come back. */
export async function answerRemoveSale(ownerId: string, kind: SellerKind): Promise<NextResponse> {
  try {
    await hideHomeSale(ownerId, kind);
    await getDb().query(`DELETE FROM ${tables[kind].sales} WHERE owner_id = $1`, [ownerId]);
    return NextResponse.json({ removed: true });
  } catch (error) {
    return failed("Owner's sale could not be deleted", error);
  }
}

const customOf = (value: unknown): CustomLook => readCustomLook(value) ?? defaultCustomLook;
const templateOf = (value: unknown): SaleTemplate => (isSaleTemplate(value) ? value : "tilet");

/** Every owner's sale that runs now or is coming, for the admin to choose from. */
export async function listHomeSaleChoices(): Promise<HomeSaleChoice[]> {
  const of = (kind: SellerKind) => `
    SELECT '${kind}' AS kind, owners.user_id::text AS "ownerId", owners.business_name AS "businessName", owners.page_id::text AS "pageId",
           ${saleColumns(kind)}, home.template, home.custom_look
      FROM ${tables[kind].sales} sales
      JOIN ${tables[kind].profiles} owners ON owners.user_id = sales.owner_id AND owners.active
      LEFT JOIN home_sales home ON home.owner_id = sales.owner_id AND home.kind = '${kind}'
     WHERE sales.ends_on >= $1::date`;
  const result = await getDb().query<Omit<HomeSaleChoice, "items" | "look"> & { itemIds: string[]; template: string | null; custom_look: unknown }>(
    `SELECT * FROM (${of("shop")} UNION ALL ${of("service")}) offered ORDER BY template IS NULL, "startsOn", "businessName"`,
    [todayInEthiopia()],
  );
  return result.rows.map(({ itemIds, template, custom_look, ...sale }) => ({
    ...sale, items: itemIds.length || null, look: template === null ? null : { template: templateOf(template), custom: customOf(custom_look) },
  }));
}

/** Shows an owner's sale at the top of the home page. False when the sale is gone or over. */
export async function showHomeSale(ownerId: string, kind: SellerKind, template: SaleTemplate, custom: CustomLook): Promise<boolean> {
  const result = await getDb().query(
    `INSERT INTO home_sales (owner_id, kind, template, custom_look)
     SELECT owner_id, $2, $3, $4 FROM ${tables[kind].sales} WHERE owner_id = $1 AND ends_on >= $5::date
     ON CONFLICT (owner_id, kind) DO UPDATE SET template = $3, custom_look = $4`,
    [ownerId, kind, template, JSON.stringify(custom), todayInEthiopia()],
  );
  return Boolean(result.rowCount);
}

export async function hideHomeSale(ownerId: string, kind: SellerKind): Promise<void> {
  await getDb().query("DELETE FROM home_sales WHERE owner_id = $1 AND kind = $2", [ownerId, kind]);
}

const PICTURES = 4;

/** The chosen sales that run now, with something to buy in them, for the top of the home page. */
export async function loadHomeSales(): Promise<HomeSale[]> {
  const today = todayInEthiopia();
  const chosen = (await listHomeSaleChoices()).filter((sale) => sale.look && saleIsOn(sale, today));
  if (!chosen.length) return [];
  const [sellers, prices] = await Promise.all([findSellers(chosen.map((sale) => sale.pageId)), loadActiveSale()]);
  const shown = await Promise.all(chosen.map(async (sale): Promise<HomeSale | null> => {
    const seller = sellers.find((candidate) => candidate.id === sale.pageId);
    if (!seller || !sale.look) return null;
    const offered = sale.kind === "shop" ? await loadShopItems(sale.ownerId, prices)
      : (await listServices({ ownerId: sale.ownerId })).map((service) => ({ name: service.name, image: service.images[0] || "", regularPrice: service.regularPrice }));
    const items = offered.filter((item) => item.regularPrice);
    if (!items.length) return null;
    return {
      ...sale.look, name: sale.name, nameAm: sale.nameAm, percent: sale.percent, endsOn: sale.endsOn,
      kind: sale.kind, sellerId: seller.id, sellerName: seller.name, count: items.length,
      pictures: items.filter((item) => item.image).slice(0, PICTURES).map(({ name, image }) => ({ name, image })),
    };
  }));
  return shown.filter((sale): sale is HomeSale => sale !== null);
}

/** What customers can buy from a shop now: its products and its packages. */
async function loadShopItems(ownerId: string, sale: ActiveSale) {
  const [products, packages] = await Promise.all([
    getDb().query<Record<string, unknown>>(`${productSelectQuery} WHERE p.owner_id = $1 AND p.is_active AND p.stock_quantity > 0 ORDER BY p.created_at DESC`, [ownerId]),
    loadPackages(getDb(), { sale, owner: ownerId }),
  ]);
  return [...products.rows.map((row) => mapProductForShop(row, sale)), ...packages.filter((pkg) => pkg.items.every((item) => item.available))];
}
