import { getDb } from "./db";
import { orderInCities, shopOwnerInCities } from "./adminCities";

// Admin → Reviews: every product review (Mesob's own products and shop owners'), newest first.

export type AdminReview = {
  id: string; productId: string; productName: string; seller: string | null;
  stars: number; text: string; photos: string[]; name: string; hidden: boolean; ratedAt: string;
};

export type ReviewFilter = "all" | "low" | "photos" | "hidden";

/** A review a city-limited admin may see: a shop owner in their cities, or a Mesob order delivered there. */
export const reviewInCities = (rating: string, param: string) =>
  `(${rating}.owner_id IS NOT NULL AND ${shopOwnerInCities(`${rating}.owner_id`, param)}
    OR ${rating}.owner_id IS NULL AND ${orderInCities(param, `${rating}.order_id`)})`;

export async function listReviews(filter: ReviewFilter, cities: string[] | null) {
  const where = [
    filter === "low" ? "ratings.stars <= 2" : filter === "photos" ? "cardinality(ratings.photos) > 0" : filter === "hidden" ? "ratings.hidden" : "TRUE",
    cities ? reviewInCities("ratings", "$1") : "TRUE",
  ].join(" AND ");
  const db = getDb();
  const [rows, totals] = await Promise.all([
    db.query<{ id: string; product_id: string; product_name: string; seller: string | null; stars: number; review: string | null; photos: string[]; display_name: string | null; hidden: boolean; updated_at: Date }>(
      `SELECT ratings.id::text, ratings.product_id::text, products.name AS product_name, shops.business_name AS seller,
              ratings.stars, ratings.review, ratings.photos, users.display_name, ratings.hidden, ratings.updated_at
         FROM shop_ratings ratings
         JOIN products ON products.id = ratings.product_id
         JOIN app_users users ON users.id = ratings.customer_id
         LEFT JOIN shop_owner_profiles shops ON shops.user_id = ratings.owner_id
        WHERE ${where}
        ORDER BY ratings.updated_at DESC
        LIMIT 200`,
      cities ? [cities] : [],
    ),
    db.query<{ total: number; average: string | null; low: number; photos: number; hidden: number }>(
      `SELECT count(*)::int AS total, round(avg(stars) FILTER (WHERE NOT hidden), 1)::text AS average,
              count(*) FILTER (WHERE stars <= 2)::int AS low, count(*) FILTER (WHERE cardinality(photos) > 0)::int AS photos,
              count(*) FILTER (WHERE hidden)::int AS hidden
         FROM shop_ratings ratings WHERE ${cities ? reviewInCities("ratings", "$1") : "TRUE"}`,
      cities ? [cities] : [],
    ),
  ]);
  const totalsRow = totals.rows[0];
  return {
    totals: { total: totalsRow.total, average: totalsRow.average ? Number(totalsRow.average) : null, low: totalsRow.low, photos: totalsRow.photos, hidden: totalsRow.hidden },
    reviews: rows.rows.map((row): AdminReview => ({
      id: row.id, productId: row.product_id, productName: row.product_name, seller: row.seller,
      stars: row.stars, text: row.review ?? "", photos: row.photos ?? [], name: row.display_name || "A customer",
      hidden: row.hidden, ratedAt: row.updated_at.toISOString(),
    })),
  };
}
