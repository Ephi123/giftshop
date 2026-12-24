import { NextResponse } from "next/server";
import { saleIsOn, todayInEthiopia } from "../holidaySale";
import { checkSellerPage, type Seller, type SellerDetails, type SellerKind, type SellerPage } from "../sellers";
import { getDb } from "./db";
import { loadActiveSale } from "./holidaySale";
import { loadOwnerSale } from "./ownSales";
import { loadPackages } from "./packages";
import { mapProductForShop, productSelectQuery } from "./products";
import { listServices } from "./services";
import { isPublicFileUrl, storePhoto } from "./storage";
import { changeUsername, ownUsername, resetUsername } from "./usernames";
import { isUuid } from "../services";
import { looksLikeUsername, normalizeUsername } from "../usernames";

// The public pages of shops and service businesses. A person with both kinds has two pages.

const tableOf = (kind: SellerKind) => (kind === "shop" ? "shop_owner_profiles" : "service_owner_profiles");

// The same rules as for their products and services: the account is on and Mesob accepted the papers.
const open = (role: string) => `owners.active AND owners.documents_status = 'approved' AND users.account_status = 'active'
  AND EXISTS (SELECT 1 FROM user_roles WHERE user_roles.user_id = owners.user_id AND user_roles.role::text = '${role}')`;

const sellersQuery = `
  SELECT owners.page_id::text AS id, 'shop' AS kind, owners.business_name AS name, categories.name AS type,
         owners.page_about AS about, owners.page_photo AS photo, owners.page_cover AS cover, owners.user_id::text AS owner_id,
         (SELECT username FROM seller_usernames names WHERE names.kind = 'shop' AND names.user_id = owners.user_id) AS username,
         (SELECT count(*) FROM products WHERE products.owner_id = owners.user_id AND products.is_active AND products.stock_quantity > 0)::int AS items,
         (SELECT json_build_object('average', round(avg(stars), 1)::float8, 'count', count(*)) FROM shop_ratings
           WHERE shop_ratings.owner_id = owners.user_id AND NOT hidden HAVING count(*) > 0) AS rating
    FROM shop_owner_profiles owners
    JOIN app_users users ON users.id = owners.user_id
    JOIN categories ON categories.id = owners.category_id
   WHERE ${open("shop_owner")}
  UNION ALL
  SELECT owners.page_id::text, 'service', owners.business_name, owners.service_type,
         owners.page_about, owners.page_photo, owners.page_cover, owners.user_id::text,
         (SELECT username FROM seller_usernames names WHERE names.kind = 'service' AND names.user_id = owners.user_id),
         (SELECT count(*) FROM services WHERE services.owner_id = owners.user_id AND services.removed_at IS NULL AND services.is_active
             AND NOT services.hidden_by_admin AND services.approved_at IS NOT NULL)::int,
         (SELECT json_build_object('average', round(avg(stars), 1)::float8, 'count', count(*)) FROM service_bookings
           WHERE service_bookings.owner_id = owners.user_id AND stars IS NOT NULL AND NOT review_hidden HAVING count(*) > 0)
    FROM service_owner_profiles owners
    JOIN app_users users ON users.id = owners.user_id
   WHERE ${open("service_owner")}`;

type SellerRow = Seller & { owner_id: string };

/** Leaves the owner's account id out. */
const toSeller = ({ owner_id: _owner, ...seller }: SellerRow): Seller => seller;

/** Every shop and service business with something to sell, best rated first. */
export async function listSellers(): Promise<Seller[]> {
  const result = await getDb().query<SellerRow>(
    `SELECT * FROM (${sellersQuery}) sellers WHERE items > 0
      ORDER BY (rating->>'average')::float8 DESC NULLS LAST, items DESC, name`,
  );
  return result.rows.map(toSeller);
}

/** By the page's id, or by its @username. */
async function findSeller(id: string): Promise<SellerRow | null> {
  const key = normalizeUsername(decodeURIComponent(id));
  const byId = isUuid(key);
  if (!byId && !looksLikeUsername(key)) return null;
  const result = await getDb().query<SellerRow>(`SELECT * FROM (${sellersQuery}) sellers WHERE ${byId ? "id" : "username"} = $1`, [key]);
  return result.rows[0] ?? null;
}

/** These sellers, the ones customers can buy from. */
export async function findSellers(ids: string[]): Promise<Seller[]> {
  const result = await getDb().query<SellerRow>(`SELECT * FROM (${sellersQuery}) sellers WHERE id = ANY($1)`, [ids]);
  return result.rows.map(toSeller);
}

/** The page's name, for the browser tab and for shared links. */
export async function loadSeller(id: string): Promise<Seller | null> {
  const found = await findSeller(id);
  return found && toSeller(found);
}

/** One seller with everything customers can buy from them now. */
export async function loadSellerDetails(id: string): Promise<SellerDetails | null> {
  const found = await findSeller(id);
  if (!found) return null;
  const offer = (await loadOwnerSale(found.owner_id, found.kind)).sale;
  const ownSale = offer && saleIsOn(offer, todayInEthiopia()) ? { name: offer.name, nameAm: offer.nameAm, percent: offer.percent, endsOn: offer.endsOn } : null;
  if (found.kind === "service") return { ...toSeller(found), sale: ownSale, products: [], packages: [], services: await listServices({ ownerId: found.owner_id }) };
  const sale = await loadActiveSale();
  const [products, packages] = await Promise.all([
    getDb().query<Record<string, unknown>>(
      `${productSelectQuery} WHERE p.owner_id = $1 AND p.is_active AND p.stock_quantity > 0 ORDER BY p.created_at DESC`,
      [found.owner_id],
    ),
    loadPackages(getDb(), { sale, owner: found.owner_id }),
  ]);
  return {
    ...toSeller(found), sale: ownSale, products: products.rows.map((row) => mapProductForShop(row, sale)),
    packages: packages.filter((pkg) => pkg.items.length > 0).map(({ orderCount: _count, ...pkg }) => pkg), services: [],
  };
}

/** The owner's own page, with its address. */
export async function loadOwnPage(ownerId: string, kind: SellerKind): Promise<(SellerPage & { id: string; name: string; type: string; username: string | null; usernameChangeAfter: string | null }) | null> {
  const type = kind === "shop" ? "(SELECT name FROM categories WHERE categories.id = category_id)" : "service_type";
  const result = await getDb().query<SellerPage & { id: string; name: string; type: string }>(
    `SELECT page_id::text AS id, business_name AS name, ${type} AS type, page_about AS about, page_photo AS photo, page_cover AS cover
       FROM ${tableOf(kind)} WHERE user_id = $1`,
    [ownerId],
  );
  const page = result.rows[0];
  if (!page) return null;
  const name = await ownUsername(kind, ownerId);
  return { ...page, username: name.username, usernameChangeAfter: name.changeAfter };
}

/** GET for an owner's own page (shops and services answer the same). */
export async function answerOwnPage(ownerId: string, kind: SellerKind): Promise<Response> {
  try {
    return NextResponse.json(await loadOwnPage(ownerId, kind), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Seller page could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your page could not be loaded." }, { status: 500 });
  }
}

/** PUT for an owner's own page: saves the picture, background and description. */
export async function saveOwnPage(request: Request, ownerId: string, kind: SellerKind): Promise<Response> {
  if (Number(request.headers.get("content-length") || 0) > 2_000_000) return NextResponse.json({ error: "The photos are too large." }, { status: 413 });
  const checked = checkSellerPage(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const { about, photo, cover } = checked.page;
  const typedUsername = checked.username;
  // New photos, or ones of ours sent back; never a link to another website, which could change later.
  if ([photo, cover].some((picture) => picture && !picture.startsWith("data:") && !isPublicFileUrl(picture))) {
    return NextResponse.json({ error: "One of the photos can't be used. Add it again." }, { status: 400 });
  }
  try {
    if (typedUsername !== undefined) {
      const refused = await changeUsername(kind, ownerId, typedUsername);
      if (refused) return NextResponse.json({ error: refused.error }, { status: refused.status });
    }
    await getDb().query(
      `UPDATE ${tableOf(kind)} SET page_about = $2, page_photo = $3, page_cover = $4 WHERE user_id = $1`,
      [ownerId, about, photo && await storePhoto(photo, "profiles"), cover && await storePhoto(cover, "profiles")],
    );
    return answerOwnPage(ownerId, kind);
  } catch (error) {
    console.error("[mesbo] Seller page could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your page could not be saved. Please try again." }, { status: 500 });
  }
}

/** Takes an owner's pictures and description off their page, when they aren't acceptable. */
export async function clearSellerPage(ownerId: string, kind: SellerKind): Promise<boolean> {
  const result = await getDb().query(
    `UPDATE ${tableOf(kind)} SET page_about = '', page_photo = NULL, page_cover = NULL WHERE user_id = $1`, [ownerId],
  );
  if (!result.rowCount) return false;
  const where = kind === "shop" ? "My shop" : "My services";
  const username = await resetUsername(kind, ownerId);
  await getDb().query(
    "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, $2, $3)",
    [ownerId, kind === "shop" ? "shop_page_cleared" : "service_page_cleared", `Mesob removed the pictures and description from your page${username ? ` and set your username back to @${username}` : ""}. Add others in ${where} → My page.`],
  );
  return true;
}
