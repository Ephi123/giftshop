import type { Pool, PoolClient } from "pg";
import { saleIsOn, todayInEthiopia, type ActiveSale, type HolidaySale, type PublicSale, type SaleCatalogCategory } from "../holidaySale";
import { defaultCustomLook, readCustomLook } from "../saleTemplates";
import { getDb } from "./db";

type Db = Pool | PoolClient;

/** The sale as the admin saved it, running or not; null before the first one. */
export async function loadHolidaySale(db: Db = getDb()): Promise<HolidaySale | null> {
  const result = await db.query<HolidaySale>(
    `SELECT name, name_am AS "nameAm", greeting, greeting_am AS "greetingAm", template, custom_look AS custom, percent, to_char(starts_on, 'YYYY-MM-DD') AS "startsOn",
            to_char(ends_on, 'YYYY-MM-DD') AS "endsOn", enabled, category_ids::text[] AS "categoryIds",
            excluded_product_ids::text[] AS "excludedProductIds", packages
       FROM holiday_sale`,
  );
  const sale = result.rows[0];
  return sale ? { ...sale, custom: readCustomLook(sale.custom) ?? defaultCustomLook } : null;
}

/** The sales that change prices today: Mesob's, and each shop owner's own on what they sell. */
export async function loadActiveSale(db: Db = getDb()): Promise<ActiveSale> {
  const today = todayInEthiopia();
  const sale = await loadHolidaySale(db);
  // Mesob's sale never touches a shop owner's price: only their own sale does.
  const owned = await db.query<{ id: string; percent: number | null }>(
    `SELECT items.id::text, sales.percent
       FROM (SELECT id, owner_id FROM products WHERE owner_id IS NOT NULL AND removed_at IS NULL
             UNION ALL SELECT id, owner_id FROM packages WHERE owner_id IS NOT NULL) items
       LEFT JOIN shop_owner_sales sales ON sales.owner_id = items.owner_id AND sales.enabled
        AND $1::date BETWEEN sales.starts_on AND sales.ends_on
        AND (sales.item_ids = '{}' OR items.id = ANY(sales.item_ids))`,
    [today],
  );
  return { mesob: sale && saleIsOn(sale, today) ? sale : null, owned: new Map(owned.rows.map((row) => [row.id, row.percent])) };
}

/** The products on the shop, by category, for the admin to choose from. */
export async function loadSaleCatalog(db: Db = getDb()): Promise<SaleCatalogCategory[]> {
  const result = await db.query<SaleCatalogCategory>(
    `SELECT categories.id::text AS id, categories.name,
            json_agg(json_build_object('id', products.id::text, 'name', products.name, 'price', products.price::float8) ORDER BY products.name) AS products
       FROM categories
       JOIN products ON products.category_id = categories.id AND products.is_active AND products.owner_id IS NULL
      GROUP BY categories.id ORDER BY categories.name`,
  );
  return result.rows;
}

export async function describeForCustomers(sale: HolidaySale, db: Db = getDb()): Promise<PublicSale> {
  const catalog = await loadSaleCatalog(db);
  const left = (category: SaleCatalogCategory) => category.products.filter((product) => !sale.excludedProductIds.includes(product.id));
  const onSale = catalog.filter((category) => sale.categoryIds.includes(category.id) && left(category).length > 0);
  return {
    name: sale.name, nameAm: sale.nameAm, greeting: sale.greeting, greetingAm: sale.greetingAm, template: sale.template, custom: sale.custom, percent: sale.percent, startsOn: sale.startsOn, endsOn: sale.endsOn,
    running: saleIsOn(sale, todayInEthiopia()),
    everything: sale.packages && onSale.length === catalog.length && onSale.every((category) => left(category).length === category.products.length),
    categories: onSale.map((category) => category.name),
  };
}

/** The sale to show customers: running now, or coming up once they were told about it. */
export async function loadPublicSale(): Promise<PublicSale | null> {
  const today = todayInEthiopia();
  const sale = await loadHolidaySale();
  if (!sale || !sale.enabled || sale.endsOn < today) return null;
  if (!saleIsOn(sale, today)) {
    const told = await getDb().query("SELECT 1 FROM holiday_sale WHERE notified_at IS NOT NULL OR emailed_at IS NOT NULL");
    if (!told.rowCount) return null;
  }
  return describeForCustomers(sale);
}
