import type { Pool, PoolClient } from "pg";
import { checkKeepsakeTiers, defaultKeepsakeTiers, type KeepsakeTier } from "../keepsake";
import { getDb } from "./db";

type Db = Pool | PoolClient;

export async function loadKeepsakeTiers(db: Db = getDb()): Promise<KeepsakeTier[]> {
  const row = (await db.query<{ tiers: unknown }>("SELECT tiers FROM keepsake_charges")).rows[0];
  const checked = checkKeepsakeTiers(row?.tiers);
  return "error" in checked ? defaultKeepsakeTiers : checked;
}

export async function saveKeepsakeTiers(tiers: KeepsakeTier[], db: Db = getDb()) {
  await db.query(
    `INSERT INTO keepsake_charges (id, tiers, updated_at) VALUES (true, $1, now())
     ON CONFLICT (id) DO UPDATE SET tiers = EXCLUDED.tiers, updated_at = now()`,
    [JSON.stringify(tiers)],
  );
}
