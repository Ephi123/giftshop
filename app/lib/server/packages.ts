import type { Pool, PoolClient } from "pg";
import { checkGiftFit, readGiftFit, type GiftFit } from "../giftFinder";
import { packagePercentOff, percentOff, putOnSale, type ActiveSale } from "../holidaySale";
import { packageLimits, type ShopPackage } from "../packages";
import { isValidQuantity, unitField, soldByAmount, asSaleUnit, formatQuantity, quantityStep } from "../units";
import { isPublicFileUrl } from "./storage";
import { SHOP_MARKUP_SQL } from "./markups";

// Loads packages with their products' current names, prices, steps and stock.

type Db = Pool | PoolClient;

const packageSelect = `
  SELECT p.id::text AS id, p.name, p.description, p.image_url, p.tag, p.price::float8 AS price,
         p.allow_budget, p.is_active, p.sort_order, p.gift_fit,
         -- A shop owner's package: customers pay Mesob's percent on top of the owner's price.
         (CASE WHEN p.owner_id IS NULL THEN 1 ELSE ${SHOP_MARKUP_SQL} END)::float8 AS markup,
         (SELECT business_name FROM shop_owner_profiles WHERE user_id = p.owner_id) AS seller,
         (SELECT page_id::text FROM shop_owner_profiles WHERE user_id = p.owner_id) AS seller_id,
         (SELECT count(*) FROM order_items oi WHERE oi.package_id = p.id)::int AS order_count,
         COALESCE(json_agg(json_build_object(
           'productId', pr.id::text, 'categoryId', pr.category_id::text, 'name', pr.name, 'quantity', pi.quantity::float8,
           'unit', pr.sale_unit, 'unitStep', pr.unit_step::float8, 'price', pr.price::float8,
           'active', pr.is_active, 'stock', pr.stock_quantity::float8,
           'image', (SELECT image_url FROM product_images img
                      WHERE img.product_id = pr.id AND img.color_option_id IS NULL
                      ORDER BY img.is_primary DESC, img.position LIMIT 1)
         ) ORDER BY pi.position) FILTER (WHERE pr.id IS NOT NULL), '[]'::json) AS items
    FROM packages p
    LEFT JOIN package_items pi ON pi.package_id = p.id
    LEFT JOIN products pr ON pr.id = pi.product_id`;

type RawLine = { productId: string; categoryId: string; name: string; quantity: number; unit: string; unitStep: number; price: number; active: boolean; stock: number; image: string | null };

/** forCustomers: the price customers pay (an owner's package with Mesob's percent); otherwise the price as set. */
function mapPackage(row: Record<string, unknown>, sale: ActiveSale | null, forCustomers = true): ShopPackage {
  const lines = (Array.isArray(row.items) ? row.items : []) as RawLine[];
  const items = lines.map((line) => putOnSale({
    productId: line.productId,
    name: line.name,
    image: line.image || "",
    quantity: Number(line.quantity),
    ...unitField(line.unit),
    unitStep: soldByAmount({ saleUnit: line.unit }) ? Number(line.unitStep) : 1,
    price: Number(line.price),
    available: Boolean(line.active) && Number(line.stock) >= Number(line.quantity) - 1e-9,
  }, percentOff(sale, line.productId, line.categoryId)));
  return putOnSale({
    id: String(row.id),
    name: String(row.name),
    description: String(row.description || ""),
    image: String(row.image_url || "") || items[0]?.image || "",
    ...(typeof row.tag === "string" && row.tag ? { tag: row.tag } : {}),
    price: forCustomers ? Math.round(Number(row.price) * Number(row.markup ?? 1) * 100) / 100 : Number(row.price),
    allowBudget: Boolean(row.allow_budget),
    active: Boolean(row.is_active),
    items,
    ...(row.gift_fit ? { fit: readGiftFit(row.gift_fit) } : {}),
    orderCount: Number(row.order_count) || 0,
    ...(typeof row.seller === "string" && typeof row.seller_id === "string" ? { seller: row.seller, sellerId: row.seller_id } : {}),
  }, packagePercentOff(sale, String(row.id)));
}

/** owner: only this shop owner's packages, or only Mesob's; left out: everyone's. admin: for editing, at the price as set. */
export async function loadPackages(db: Db, options: { admin?: boolean; ids?: string[]; sale?: ActiveSale | null; owner?: string | "mesob" } = {}): Promise<ShopPackage[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (!options.admin) where.push("p.is_active");
  if (options.ids) {
    params.push(options.ids);
    where.push(`p.id = ANY($${params.length}::uuid[])`);
  }
  if (options.owner === "mesob") where.push("p.owner_id IS NULL");
  else if (options.owner) {
    params.push(options.owner);
    where.push(`p.owner_id = $${params.length}`);
  }
  const result = await db.query(
    `${packageSelect} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     GROUP BY p.id ORDER BY p.owner_id IS NOT NULL, p.sort_order, p.created_at`,
    params,
  );
  return result.rows.map((row) => mapPackage(row as Record<string, unknown>, options.sale ?? null, !options.admin));
}

export type PackageInput = {
  name: string; description: string; image: string; tag: string; price: number;
  allowBudget: boolean; active: boolean; items: { productId: string; quantity: number }[];
  /** null: not sent, so the saved one stays. */
  fit: GiftFit | null;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checks a package; product steps are checked against the database. A shop owner's holds only their own products. */
export async function parsePackageInput(db: Db, value: unknown, ownerId: string | null = null): Promise<{ input: PackageInput } | { error: string }> {
  if (typeof value !== "object" || value === null) return { error: "Send the package as JSON." };
  const body = value as Record<string, unknown>;
  const text = (field: unknown) => (typeof field === "string" ? field.trim() : "");
  const name = text(body.name);
  const description = text(body.description);
  const image = text(body.image);
  const tag = text(body.tag);
  const price = Number(body.price);
  if (!name) return { error: "Give the package a name." };
  if (name.length > packageLimits.name) return { error: `Keep the name under ${packageLimits.name} characters.` };
  if (description.length > packageLimits.description) return { error: `Keep the description under ${packageLimits.description} characters.` };
  if (tag.length > packageLimits.tag) return { error: `Keep the label under ${packageLimits.tag} characters.` };
  const badPhoto = { error: "This photo can't be used. Choose another one." };
  if (image.startsWith("data:")) {
    if (image.length > 700_000 || !/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(image)) return badPhoto;
  } else if (ownerId && image && !isPublicFileUrl(image)) return badPhoto;
  else if (image && !/^https?:\/\/\S+$/i.test(image)) return { error: "The picture must be a full link starting with https://, or left empty to use the first product's photo." };
  if (!Number.isFinite(price) || price <= 0 || price > 10_000_000 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6) {
    return { error: "Enter a package price above 0, to the cent." };
  }
  const fit = body.fit === undefined || body.fit === null ? null : checkGiftFit(body.fit);
  if (fit && "error" in fit) return { error: fit.error };
  if (!Array.isArray(body.items) || body.items.length === 0) return { error: "Add at least one product to the package." };
  if (body.items.length > packageLimits.items) return { error: `A package can have at most ${packageLimits.items} products.` };
  const items: PackageInput["items"] = [];
  for (const raw of body.items) {
    const item = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    if (typeof item.productId !== "string" || !uuid.test(item.productId)) return { error: "A product in the package isn't valid." };
    if (items.some((existing) => existing.productId === item.productId)) return { error: "Each product can be in a package only once." };
    items.push({ productId: item.productId, quantity: Number(item.quantity) });
  }
  const products = await db.query<{ id: string; name: string; sale_unit: string; unit_step: number }>(
    "SELECT id::text, name, sale_unit, unit_step::float8 AS unit_step FROM products WHERE id = ANY($1::uuid[]) AND is_active AND ($2::uuid IS NULL OR owner_id = $2)",
    [items.map((item) => item.productId), ownerId],
  );
  const byId = new Map(products.rows.map((row) => [row.id, row]));
  for (const item of items) {
    const product = byId.get(item.productId);
    if (!product) return { error: "A product in the package is no longer on sale." };
    const sold = { saleUnit: asSaleUnit(product.sale_unit), unitStep: product.unit_step };
    if (!isValidQuantity(item.quantity, sold) || item.quantity > 10_000) {
      return { error: soldByAmount(sold) ? `Set ${product.name} in steps of ${formatQuantity(quantityStep(sold), sold.saleUnit)}.` : `Set a whole number of ${product.name}.` };
    }
  }
  return { input: { name, description, image, tag, price: Math.round(price * 100) / 100, allowBudget: body.allowBudget === true, active: body.active !== false, items, fit: fit?.fit ?? null } };
}

export async function savePackageItems(db: Db, packageId: string, items: PackageInput["items"]) {
  await db.query("DELETE FROM package_items WHERE package_id = $1", [packageId]);
  for (const [position, item] of items.entries()) {
    await db.query(
      "INSERT INTO package_items (package_id, product_id, quantity, position) VALUES ($1, $2, $3, $4)",
      [packageId, item.productId, item.quantity, position],
    );
  }
}
