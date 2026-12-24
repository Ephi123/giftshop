import type { Pool, PoolClient } from "pg";
import { checkSpendDiscount, defaultSpendDiscount, type SpendDiscount } from "../spendDiscount";
import { getDb } from "./db";

type Db = Pool | PoolClient;

export async function loadSpendDiscount(db: Db = getDb()): Promise<SpendDiscount> {
  const row = (await db.query<{ active: boolean; steps: unknown }>("SELECT active, steps FROM spend_discounts")).rows[0];
  const checked = checkSpendDiscount(row ? { active: row.active, steps: row.steps } : null);
  return "error" in checked ? defaultSpendDiscount : checked;
}

export async function saveSpendDiscount(settings: SpendDiscount, db: Db = getDb()) {
  await db.query(
    `INSERT INTO spend_discounts (id, active, steps, updated_at) VALUES (true, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET active = EXCLUDED.active, steps = EXCLUDED.steps, updated_at = now()`,
    [settings.active, JSON.stringify(settings.steps)],
  );
}
