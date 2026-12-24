import type { Pool, PoolClient } from "pg";
import {
  reasonLabel, type AdminReport, type DocumentKind, type OrderSeller, type OwnerDocuments, type ReportAction, type ReportReason,
} from "../trust";
import { getDb } from "./db";
import { syncShown } from "./shopOwners";
import { deleteFile, newKey, putFile, readFile, storageEnabled, storePhotos } from "./storage";

// Shop owners' papers, buyers' ratings of shop owners' products, and customers' reports on
// owners, with what the admin does about them.

type Db = Pool | PoolClient;
const firstName = (name: string | null | undefined) => (name || "").trim().split(/\s+/)[0] || "A customer";

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// ---------- Papers ----------

/** Shop owners and service owners both send papers; each kind has its own profile table. */
export type OwnerKind = "shop" | "service";
const profiles: Record<OwnerKind, string> = { shop: "shop_owner_profiles", service: "service_owner_profiles" };
const ownerPage: Record<OwnerKind, string> = { shop: "My shop", service: "My services" };
const adminTab: Record<OwnerKind, string> = { shop: "Admin → Shop owners", service: "Admin → Services" };

export async function loadOwnerDocuments(ownerId: string, kind: OwnerKind, db: Db = getDb()): Promise<OwnerDocuments> {
  const [profile, documents] = await Promise.all([
    db.query<{ status: OwnerDocuments["status"]; note: string | null }>(
      `SELECT documents_status AS status, documents_note AS note FROM ${profiles[kind]} WHERE user_id = $1`, [ownerId],
    ),
    db.query<{ kind: DocumentKind; fileName: string; contentType: "image/jpeg" | "application/pdf"; sizeBytes: number; uploadedAt: Date }>(
      `SELECT kind, file_name AS "fileName", content_type AS "contentType", size_bytes AS "sizeBytes", uploaded_at AS "uploadedAt"
         FROM owner_documents WHERE owner_id = $1 ORDER BY kind`,
      [ownerId],
    ),
  ]);
  return {
    status: profile.rows[0]?.status ?? "missing",
    note: profile.rows[0]?.note ?? null,
    documents: documents.rows.map((row) => ({ ...row, uploadedAt: row.uploadedAt.toISOString() })),
  };
}

/** Whether Mesob accepted this owner's papers: only then can they add products or services. */
export async function papersAccepted(ownerId: string, kind: OwnerKind, db: Db = getDb()): Promise<boolean> {
  const result = await db.query(`SELECT 1 FROM ${profiles[kind]} WHERE user_id = $1 AND documents_status = 'approved'`, [ownerId]);
  return Boolean(result.rowCount);
}

/** Keeps one paper. With both sent, they wait for the admin, who is told. Checked papers stay as they are. */
export async function saveOwnerDocument(
  ownerId: string,
  kind: OwnerKind,
  document: { kind: DocumentKind; fileName: string; contentType: string; base64: string },
): Promise<OwnerDocuments | string> {
  return inTransaction(async (client) => {
    const profile = await client.query<{ status: string; business_name: string }>(
      `SELECT documents_status AS status, business_name FROM ${profiles[kind]} WHERE user_id = $1 FOR UPDATE`, [ownerId],
    );
    if (!profile.rows[0]) return "Your account is turned off. Contact Mesob.";
    if (profile.rows[0].status === "approved") return "Mesob has already checked your papers. To change them, contact Mesob.";
    // With Cloudflare R2 set up, the paper goes there (private) and only its key stays here.
    const key = storageEnabled()
      ? await putFile("private", newKey("papers", document.contentType), Buffer.from(document.base64, "base64"), document.contentType)
      : null;
    const before = await client.query<{ storage_key: string | null }>(
      "SELECT storage_key FROM owner_documents WHERE owner_id = $1 AND kind = $2", [ownerId, document.kind],
    );
    await client.query(
      `INSERT INTO owner_documents (owner_id, kind, content_type, file_name, data_base64, storage_key, size_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (owner_id, kind) DO UPDATE
         SET content_type = EXCLUDED.content_type, file_name = EXCLUDED.file_name, data_base64 = EXCLUDED.data_base64,
             storage_key = EXCLUDED.storage_key,
             size_bytes = EXCLUDED.size_bytes, uploaded_at = now(), ai_check = NULL, ai_checked_at = NULL`,
      [ownerId, document.kind, document.contentType, document.fileName, key ? null : document.base64, key,
        Math.floor((document.base64.length * 3) / 4)],
    );
    // The paper it replaces is no longer needed.
    const old = before.rows[0]?.storage_key;
    if (old) await deleteFile("private", old).catch(() => undefined);
    const count = await client.query<{ count: number }>("SELECT count(*)::int AS count FROM owner_documents WHERE owner_id = $1", [ownerId]);
    if (count.rows[0].count >= 2 && profile.rows[0].status !== "waiting") {
      await client.query(`UPDATE ${profiles[kind]} SET documents_status = 'waiting', documents_note = NULL WHERE user_id = $1`, [ownerId]);
      await client.query(
        "INSERT INTO user_notifications (recipient_role, event_type, message) VALUES ('admin', $2, $1)",
        [`${profile.rows[0].business_name} sent their business licence and national ID. Check them in ${adminTab[kind]}.`, `${kind}_documents_submitted`],
      );
    }
    return loadOwnerDocuments(ownerId, kind, client);
  });
}

/** A paper: the file itself (in Postgres) or its key in Cloudflare R2. */
export async function loadDocumentFile(ownerId: string, kind: DocumentKind) {
  const result = await getDb().query<{ content_type: string; file_name: string; data_base64: string | null; storage_key: string | null }>(
    "SELECT content_type, file_name, data_base64, storage_key FROM owner_documents WHERE owner_id = $1 AND kind = $2", [ownerId, kind],
  );
  return result.rows[0] ?? null;
}

/** The file of a paper as base64, wherever it is kept (the ID check sends it to Gemini). */
export async function documentBase64(file: { data_base64: string | null; storage_key: string | null }): Promise<string> {
  if (file.data_base64) return file.data_base64;
  if (file.storage_key) return (await readFile("private", file.storage_key)).toString("base64");
  throw new Error("The paper has no file.");
}

/**
 * The admin accepts the papers (the owner can add products or services, and their approved
 * ones go on sale), or sends them back with a reason (what they sell comes off sale until they
 * send new ones and the admin accepts).
 */
export async function reviewDocuments(ownerId: string, kind: OwnerKind, answer: { approve: true } | { note: string }): Promise<"" | "missing" | "not-ready"> {
  return inTransaction(async (client) => {
    const found = await client.query<{ status: string }>(
      `SELECT documents_status AS status FROM ${profiles[kind]} WHERE user_id = $1 FOR UPDATE`, [ownerId],
    );
    const status = found.rows[0]?.status;
    if (!status) return "missing";
    if ("approve" in answer ? status !== "waiting" : status === "missing") return "not-ready";
    await client.query(
      `UPDATE ${profiles[kind]} SET documents_status = $2, documents_note = $3, documents_checked_at = now() WHERE user_id = $1`,
      [ownerId, "approve" in answer ? "approved" : "not-approved", "approve" in answer ? null : answer.note],
    );
    if (kind === "shop") await syncShown(client, ownerId);
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'documents_reviewed', $2)",
      [ownerId, "approve" in answer
        ? kind === "shop"
          ? "Mesob checked your business licence and national ID. You can add products now; Mesob checks each one before customers see it."
          : "Mesob checked your business licence and national ID. You can add services now; Mesob checks each one before customers see it."
        : `Mesob couldn't accept your papers: ${answer.note} Send them again in ${ownerPage[kind]} → Papers.`],
    );
    return "";
  });
}

// ---------- What a customer can rate or report, per order ----------

export async function sellersForOrders(orderIds: string[], customerId: string): Promise<Map<string, OrderSeller[]>> {
  const sellers = new Map<string, OrderSeller[]>();
  if (!orderIds.length) return sellers;
  const db = getDb();
  type Rated = { productId: string; name: string; stars: number | null; text: string | null; photos: string[] | null };
  const [shops, services, reports, mesob] = await Promise.all([
    db.query<{ order_id: string; owner_id: string; business_name: string; page_id: string; products: Rated[] }>(
      `SELECT sales.order_id::text, sales.owner_id::text, owners.business_name, owners.page_id::text,
              json_agg(json_build_object('productId', sales.product_id, 'name', sales.product_name, 'stars', ratings.stars, 'text', ratings.review, 'photos', ratings.photos)
                       ORDER BY sales.product_name) AS products
         FROM shop_sales sales
         JOIN shop_owner_profiles owners ON owners.user_id = sales.owner_id
         LEFT JOIN shop_ratings ratings ON ratings.order_id = sales.order_id AND ratings.product_id = sales.product_id
        WHERE sales.order_id = ANY($1::uuid[])
        GROUP BY sales.order_id, sales.owner_id, owners.business_name, owners.page_id`,
      [orderIds],
    ),
    db.query<{ order_id: string; owner_id: string; business_name: string; page_id: string | null }>(
      `SELECT bookings.order_id::text, bookings.owner_id::text, bookings.business_name, owners.page_id::text
         FROM service_bookings bookings LEFT JOIN service_owner_profiles owners ON owners.user_id = bookings.owner_id
        WHERE bookings.order_id = ANY($1::uuid[]) AND bookings.owner_id IS NOT NULL`,
      [orderIds],
    ),
    db.query<{ order_id: string; owner_id: string; status: "open" | "closed"; action: ReportAction | null; admin_note: string | null }>(
      "SELECT order_id::text, owner_id::text, status, action, admin_note FROM owner_reports WHERE reporter_id = $2 AND order_id = ANY($1::uuid[])",
      [orderIds, customerId],
    ),
    // Mesob's own products in the order, to rate them too.
    db.query<{ order_id: string; products: Rated[] }>(
      `SELECT items.order_id::text,
              json_agg(DISTINCT jsonb_build_object('productId', items.product_id, 'name', items.product_name, 'stars', ratings.stars, 'text', ratings.review, 'photos', ratings.photos)) AS products
         FROM order_items items
         JOIN products ON products.id = items.product_id AND products.owner_id IS NULL
         LEFT JOIN shop_ratings ratings ON ratings.order_id = items.order_id AND ratings.product_id = items.product_id
        WHERE items.order_id = ANY($1::uuid[])
        GROUP BY items.order_id`,
      [orderIds],
    ),
  ]);
  const ratedProduct = (product: Rated) => ({
    productId: product.productId, name: product.name,
    ...(product.stars ? { stars: product.stars } : {}), ...(product.text ? { text: product.text } : {}),
    ...(product.photos?.length ? { photos: product.photos } : {}),
  });
  const reportOf = (orderId: string, ownerId: string) => {
    const row = reports.rows.find((report) => report.order_id === orderId && report.owner_id === ownerId);
    return row ? { report: { status: row.status, ...(row.action ? { action: row.action } : {}), ...(row.admin_note ? { note: row.admin_note } : {}) } } : {};
  };
  const add = (orderId: string, seller: OrderSeller) => sellers.set(orderId, [...(sellers.get(orderId) || []), seller]);
  for (const row of mesob.rows) {
    add(row.order_id, { ownerId: "mesob", kind: "shop", businessName: "Mesob", mesob: true, products: row.products.map(ratedProduct) });
  }
  for (const row of services.rows) {
    add(row.order_id, { ownerId: row.owner_id, kind: "service", businessName: row.business_name, ...(row.page_id ? { pageId: row.page_id } : {}), products: [], ...reportOf(row.order_id, row.owner_id) });
  }
  for (const row of shops.rows) {
    add(row.order_id, {
      ownerId: row.owner_id, kind: "shop", businessName: row.business_name, pageId: row.page_id, ...reportOf(row.order_id, row.owner_id),
      products: row.products.map(ratedProduct),
    });
  }
  return sellers;
}

// ---------- Ratings ----------

/** The buyer rates a shop owner's product from a delivered order, and can change it later. */
export async function rateShopProduct(customerId: string, input: { orderId: string; productId: string; stars: number; text: string; photos: string[] }): Promise<{ error: string; status: number } | null> {
  // Photos go to storage first (outside the transaction): kept ones must be this rating's own.
  const before = await getDb().query<{ photos: string[] }>("SELECT photos FROM shop_ratings WHERE order_id = $1 AND product_id = $2 AND customer_id = $3", [input.orderId, input.productId, customerId]);
  const kept = new Set(before.rows[0]?.photos ?? []);
  if (input.photos.some((photo) => !photo.startsWith("data:") && !kept.has(photo))) return { error: "A photo isn't valid. Choose another one.", status: 400 };
  const photos = await storePhotos(input.photos, "reviews");
  return inTransaction(async (client) => {
    // Any product in the order: a shop owner's (owner_id) or Mesob's own (no owner).
    const found = await client.query<{ status: string; owner_id: string | null; product_name: string; display_name: string | null }>(
      `SELECT orders.status, products.owner_id::text, items.product_name, users.display_name
         FROM orders
         JOIN order_items items ON items.order_id = orders.id AND items.product_id = $3
         JOIN products ON products.id = items.product_id
         JOIN app_users users ON users.id = orders.customer_id
        WHERE orders.id = $1 AND orders.customer_id = $2
        LIMIT 1`,
      [input.orderId, customerId, input.productId],
    );
    const sale = found.rows[0];
    if (!sale) return { error: "This isn't in your order.", status: 404 };
    if (sale.status !== "delivered") return { error: "You can rate it once it is delivered.", status: 409 };
    const saved = await client.query<{ inserted: boolean }>(
      `INSERT INTO shop_ratings (order_id, product_id, owner_id, customer_id, stars, review, photos)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (order_id, product_id) DO UPDATE SET stars = EXCLUDED.stars, review = EXCLUDED.review, photos = EXCLUDED.photos, updated_at = now()
       RETURNING (xmax = 0) AS inserted`,
      [input.orderId, input.productId, sale.owner_id, customerId, input.stars, input.text || null, photos],
    );
    if (saved.rows[0].inserted && sale.owner_id) {
      await client.query(
        "INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, 'shop_rated', $3)",
        [sale.owner_id, input.orderId, `${firstName(sale.display_name)} rated ${sale.product_name}: ${input.stars} out of 5 stars.`],
      );
    }
    // A poor rating (1 or 2 stars) is worth the admin's look, new or changed.
    if (input.stars <= 2) {
      await client.query(
        "INSERT INTO user_notifications (recipient_role, order_id, event_type, message) SELECT 'admin', NULL, 'shop_rating_low', $1",
        [`${sale.product_name} got ${input.stars} out of 5 stars${input.text ? `: "${input.text.slice(0, 120)}"` : "."} See it in Admin → ${sale.owner_id ? "Shop owners" : "Reviews"}.`],
      );
    }
    return null;
  });
}

export type RatingRow = { stars: number; name: string; text: string; ratedAt: string; photos: string[] };

/** What buyers said about one product, newest first. */
export async function productRatings(productId: string): Promise<RatingRow[]> {
  const result = await getDb().query<{ stars: number; display_name: string | null; review: string | null; updated_at: Date; photos: string[] }>(
    `SELECT ratings.stars, users.display_name, ratings.review, ratings.updated_at, ratings.photos
       FROM shop_ratings ratings JOIN app_users users ON users.id = ratings.customer_id
      WHERE ratings.product_id = $1 AND NOT ratings.hidden
      ORDER BY ratings.updated_at DESC LIMIT 50`,
    [productId],
  );
  return result.rows.map((row) => ({ stars: row.stars, name: firstName(row.display_name), text: row.review || "", ratedAt: row.updated_at.toISOString(), photos: row.photos ?? [] }));
}

export type OwnerRating = { id: string; stars: number; name: string; text: string; ratedAt: string; product: string; hidden: boolean };

/** An owner's average (hidden ratings left out) and their latest ratings. */
export async function ownerRatings(ownerId: string, { withHidden = false, limit = 10 } = {}) {
  const db = getDb();
  const [summary, latest] = await Promise.all([
    db.query<{ average: number; count: number }>(
      "SELECT round(avg(stars), 1)::float8 AS average, count(*)::int AS count FROM shop_ratings WHERE owner_id = $1 AND NOT hidden", [ownerId],
    ),
    db.query<{ id: string; stars: number; display_name: string | null; review: string | null; updated_at: Date; name: string; hidden: boolean }>(
      `SELECT ratings.id::text, ratings.stars, users.display_name, ratings.review, ratings.updated_at, products.name, ratings.hidden
         FROM shop_ratings ratings
         JOIN app_users users ON users.id = ratings.customer_id
         JOIN products ON products.id = ratings.product_id
        WHERE ratings.owner_id = $1 AND ($2 OR NOT ratings.hidden)
        ORDER BY ratings.updated_at DESC LIMIT $3`,
      [ownerId, withHidden, limit],
    ),
  ]);
  const { average, count } = summary.rows[0];
  return {
    rating: count ? { average, count } : null,
    ratings: latest.rows.map((row): OwnerRating => ({
      id: row.id, stars: row.stars, name: firstName(row.display_name), text: row.review || "", ratedAt: row.updated_at.toISOString(),
      product: row.name, hidden: row.hidden,
    })),
  };
}

export async function setRatingHidden(id: string, hidden: boolean): Promise<boolean> {
  const result = await getDb().query<{ owner_id: string | null; product: string }>(
    `UPDATE shop_ratings SET hidden = $2 WHERE id = $1
     RETURNING owner_id::text, (SELECT name FROM products WHERE products.id = shop_ratings.product_id) AS product`, [id, hidden],
  );
  const row = result.rows[0];
  // A shop owner hears about it; Mesob's own products have no owner to tell.
  if (row?.owner_id) {
    await getDb().query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'rating_hidden', $2)",
      [row.owner_id, hidden ? `Mesob hid a rating of ${row.product}; customers no longer see it.` : `Mesob showed a rating of ${row.product} again.`],
    );
  }
  return Boolean(row);
}

// ---------- Reports ----------

/** Who in this customer's order can be reported: its shop owners, and the service's owner. */
async function ownerInOrder(db: Db, orderId: string, ownerId: string) {
  const result = await db.query<{ kind: "shop" | "service"; business_name: string }>(
    `SELECT 'shop' AS kind, owners.business_name FROM shop_sales sales JOIN shop_owner_profiles owners ON owners.user_id = sales.owner_id
      WHERE sales.order_id = $1 AND sales.owner_id = $2
     UNION ALL
     SELECT 'service', business_name FROM service_bookings WHERE order_id = $1 AND owner_id = $2
     LIMIT 1`,
    [orderId, ownerId],
  );
  return result.rows[0] ?? null;
}

export async function createReport(
  customerId: string,
  input: { orderId: string; ownerId: string; reason: ReportReason; details: string },
): Promise<{ error: string; status: number } | null> {
  return inTransaction(async (client) => {
    const order = await client.query<{ order_number: string; payment_status: string }>(
      "SELECT order_number, payment_status FROM orders WHERE id = $1 AND customer_id = $2", [input.orderId, customerId],
    );
    if (!order.rows[0]) return { error: "This isn't your order.", status: 404 };
    if (order.rows[0].payment_status === "pending" || order.rows[0].payment_status === "cancelled") {
      return { error: "You can report a seller once your order is placed and paid.", status: 409 };
    }
    const owner = await ownerInOrder(client, input.orderId, input.ownerId);
    if (!owner) return { error: "This seller isn't in your order.", status: 404 };
    const saved = await client.query(
      `INSERT INTO owner_reports (owner_id, owner_kind, business_name, reporter_id, order_id, reason, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (order_id, owner_id, reporter_id) DO NOTHING`,
      [input.ownerId, owner.kind, owner.business_name, customerId, input.orderId, input.reason, input.details],
    );
    if (!saved.rowCount) return { error: `You already reported ${owner.business_name} for this order. Mesob will tell you what it did.`, status: 409 };
    await client.query(
      "INSERT INTO user_notifications (recipient_role, order_id, event_type, message) VALUES ('admin', $1, 'owner_reported', $2)",
      [input.orderId, `A customer reported ${owner.business_name} (order ${order.rows[0].order_number}): ${reasonLabel(input.reason)}. See Admin → Reports.`],
    );
    return null;
  });
}

export async function listReports(): Promise<AdminReport[]> {
  const result = await getDb().query(
    `SELECT reports.id::text, reports.status, reports.reason, reports.details, reports.created_at, reports.action, reports.admin_note, reports.decided_at,
            reports.owner_id::text AS owner_id, reports.owner_kind, reports.business_name,
            owner_users.display_name AS owner_name, owner_profiles.phone_e164 AS owner_phone,
            COALESCE(shops.active, services.active, false) AS owner_active,
            (SELECT count(*) FROM owner_reports other WHERE other.owner_id = reports.owner_id)::int AS owner_reports,
            (SELECT count(*) FROM owner_reports other WHERE other.owner_id = reports.owner_id AND other.status = 'open')::int AS owner_open,
            CASE WHEN reports.owner_kind = 'shop'
              THEN (SELECT json_build_object('average', round(avg(stars), 1)::float8, 'count', count(*)) FROM shop_ratings
                     WHERE owner_id = reports.owner_id AND NOT hidden HAVING count(*) > 0)
              ELSE (SELECT json_build_object('average', round(avg(stars), 1)::float8, 'count', count(*)) FROM service_bookings
                     WHERE owner_id = reports.owner_id AND stars IS NOT NULL AND NOT review_hidden HAVING count(*) > 0) END AS owner_rating,
            reporter_users.display_name AS reporter_name, reporter_profiles.phone_e164 AS reporter_phone,
            reports.order_id::text AS order_id, orders.order_number, orders.placed_at, orders.status AS order_status,
            ARRAY(SELECT product_name FROM shop_sales WHERE order_id = reports.order_id AND owner_id = reports.owner_id
                  UNION ALL SELECT service_name FROM service_bookings WHERE order_id = reports.order_id AND owner_id = reports.owner_id) AS about
       FROM owner_reports reports
       JOIN orders ON orders.id = reports.order_id
       LEFT JOIN app_users owner_users ON owner_users.id = reports.owner_id
       LEFT JOIN customer_profiles owner_profiles ON owner_profiles.user_id = reports.owner_id
       LEFT JOIN shop_owner_profiles shops ON shops.user_id = reports.owner_id AND reports.owner_kind = 'shop'
       LEFT JOIN service_owner_profiles services ON services.user_id = reports.owner_id AND reports.owner_kind = 'service'
       LEFT JOIN app_users reporter_users ON reporter_users.id = reports.reporter_id
       LEFT JOIN customer_profiles reporter_profiles ON reporter_profiles.user_id = reports.reporter_id
      ORDER BY reports.status = 'open' DESC, reports.created_at DESC
      LIMIT 300`,
  );
  return result.rows.map((row) => ({
    id: row.id, status: row.status, reason: row.reason, details: row.details, createdAt: row.created_at.toISOString(),
    action: row.action, adminNote: row.admin_note, decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
    owner: {
      id: row.owner_id, kind: row.owner_kind, businessName: row.business_name, name: row.owner_name || "", phone: row.owner_phone,
      active: row.owner_active, reports: row.owner_reports, openReports: row.owner_open, rating: row.owner_rating,
    },
    reporter: { name: row.reporter_name || "", phone: row.reporter_phone },
    order: { id: row.order_id, number: row.order_number, placedAt: row.placed_at.toISOString(), status: row.order_status, about: row.about },
  }));
}

/**
 * The admin answers a report. The customer is told the answer; for a warning, hiding or turning
 * off, the owner is told too. Hiding takes what was reported off sale; turning off stops the
 * owner's account (all their products or services) until the admin turns it on again.
 */
export async function decideReport(id: string, adminId: string, action: ReportAction, note: string): Promise<"" | "missing" | "closed"> {
  return inTransaction(async (client) => {
    const found = await client.query<{ status: string; owner_id: string; owner_kind: "shop" | "service"; business_name: string; reporter_id: string; order_id: string; order_number: string }>(
      `SELECT reports.status, reports.owner_id::text, reports.owner_kind, reports.business_name, reports.reporter_id::text,
              reports.order_id::text, orders.order_number
         FROM owner_reports reports JOIN orders ON orders.id = reports.order_id
        WHERE reports.id = $1 FOR UPDATE OF reports`,
      [id],
    );
    const report = found.rows[0];
    if (!report) return "missing";
    if (report.status !== "open") return "closed";
    const tellOwner = (message: string) => client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'owner_warned', $2)", [report.owner_id, message],
    );
    if (action === "warned") {
      await tellOwner(`Mesob warning about order ${report.order_number}: ${note}`);
    } else if (action === "hidden") {
      if (report.owner_kind === "shop") {
        await client.query(
          "UPDATE products SET hidden_by_admin = true WHERE id IN (SELECT product_id FROM shop_sales WHERE order_id = $1 AND owner_id = $2)",
          [report.order_id, report.owner_id],
        );
        await syncShown(client, report.owner_id);
      } else {
        await client.query(
          "UPDATE services SET hidden_by_admin = true WHERE id IN (SELECT service_id FROM service_bookings WHERE order_id = $1 AND owner_id = $2)",
          [report.order_id, report.owner_id],
        );
      }
      await tellOwner(`Mesob took what you sold in order ${report.order_number} off the shop after a customer's report: ${note}`);
    } else if (action === "suspended") {
      const table = report.owner_kind === "shop" ? "shop_owner_profiles" : "service_owner_profiles";
      await client.query(`UPDATE ${table} SET active = false, off_reason = $2 WHERE user_id = $1`, [report.owner_id, note]);
      if (report.owner_kind === "shop") await syncShown(client, report.owner_id);
      await tellOwner(`Mesob turned off your account after a customer's report: ${note}`);
    }
    await client.query(
      "UPDATE owner_reports SET status = 'closed', action = $2, admin_note = $3, decided_at = now(), decided_by = $4 WHERE id = $1",
      [id, action, note, adminId],
    );
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, 'report_decided', $3)",
      [report.reporter_id, report.order_id, `Mesob looked at your report about ${report.business_name}: ${note}`],
    );
    return "";
  });
}
