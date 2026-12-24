import type { Pool, PoolClient } from "pg";
import type { Markups } from "../markups";
import { getDb } from "./db";

type Db = Pool | PoolClient;

/** SQL for the shop percent as a factor (1.08 for 8%), for prices read straight from the database. */
export const SHOP_MARKUP_SQL = "(1 + COALESCE((SELECT shop_percent FROM mesob_markups), 0) / 100)";
/** The same for services. */
export const SERVICE_MARKUP_SQL = "(1 + COALESCE((SELECT service_percent FROM mesob_markups), 0) / 100)";

export async function loadMarkups(db: Db = getDb()): Promise<Markups> {
  const row = (await db.query<Markups>(
    `SELECT shop_percent::float8 AS "shopPercent", service_percent::float8 AS "servicePercent" FROM mesob_markups`,
  )).rows[0];
  return row ?? { shopPercent: 0, servicePercent: 0 };
}

/** Saves the percents and puts the shop percent on every shop product's customer price at once. */
export async function saveMarkups(markups: Markups, db: Db = getDb()) {
  await db.query(
    `INSERT INTO mesob_markups (id, shop_percent, service_percent, updated_at) VALUES (true, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET shop_percent = EXCLUDED.shop_percent, service_percent = EXCLUDED.service_percent, updated_at = now()`,
    [markups.shopPercent, markups.servicePercent],
  );
  await db.query(
    `UPDATE products SET price = round(owner_price * ${SHOP_MARKUP_SQL}, 2)
      WHERE owner_id IS NOT NULL AND owner_price IS NOT NULL AND price <> round(owner_price * ${SHOP_MARKUP_SQL}, 2)`,
  );
}
