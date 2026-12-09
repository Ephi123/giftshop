import { Pool } from "pg";

const globalForPool = globalThis as typeof globalThis & {
  mesboPool?: Pool;
  mesboSchemaReady?: Promise<void>;
};

export function getDb(): Pool {
  if (globalForPool.mesboPool) return globalForPool.mesboPool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be configured for server-side data access.");
  }
  const ssl = process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined;
  // One shared pool per server process. Creating a pool per request (the old
  // production behaviour) quickly exhausts the database's connection limit.
  const pool = new Pool({ connectionString, ssl, max: 10 });
  globalForPool.mesboPool = pool;
  return pool;
}

/**
 * Applies small, idempotent schema upgrades the current code depends on, once per
 * server process. Mirrors database/migrations/006-gift-opened-and-order-notifications.sql
 * so an installation that skipped that file keeps working. Safe to run repeatedly.
 */
export function ensureSchema(): Promise<void> {
  if (!globalForPool.mesboSchemaReady) {
    globalForPool.mesboSchemaReady = (async () => {
      const client = await getDb().connect();
      try {
        await client.query("BEGIN");
        await client.query("ALTER TABLE gifts ADD COLUMN IF NOT EXISTS opened_at timestamptz");
        await client.query(
          "ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check",
        );
        await client.query(
          `ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
             CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened'))`,
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        // Usually a permissions problem: run the migration file manually instead.
        console.error(
          "[mesbo] Automatic schema upgrade failed; run database/migrations/006-gift-opened-and-order-notifications.sql.",
          error instanceof Error ? error.message : error,
        );
      } finally {
        client.release();
      }
    })();
  }
  return globalForPool.mesboSchemaReady;
}
