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
 * server process. Mirrors database/migrations/006, 007, 008 and 009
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
             CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied'))`,
        );
        await client.query(
          `CREATE TABLE IF NOT EXISTS gift_access_attempts (
             id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
             gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
             phone_e164 text,
             succeeded boolean NOT NULL DEFAULT false,
             attempted_at timestamptz NOT NULL DEFAULT now()
           )`,
        );
        await client.query(
          "CREATE INDEX IF NOT EXISTS gift_access_attempts_recent_idx ON gift_access_attempts(gift_id, attempted_at DESC)",
        );
        await client.query(
          `CREATE TABLE IF NOT EXISTS gift_replies (
             id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
             gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
             note text NOT NULL DEFAULT '',
             media_type gift_media_type NOT NULL,
             media_content_type text NOT NULL,
             media_file_name text NOT NULL,
             media_data_base64 text NOT NULL,
             media_size_bytes bigint NOT NULL CHECK (media_size_bytes > 0),
             seen_at timestamptz,
             created_at timestamptz NOT NULL DEFAULT now()
           )`,
        );
        await client.query(
          "CREATE INDEX IF NOT EXISTS gift_replies_gift_created_idx ON gift_replies(gift_id, created_at)",
        );
        await client.query("ALTER TABLE gifts ADD COLUMN IF NOT EXISTS message_code text");
        await client.query("ALTER TABLE gifts ADD COLUMN IF NOT EXISTS recipient_notified_at timestamptz");
        await client.query(
          `UPDATE gifts
              SET message_code = translate(upper(substr(md5(id::text || random()::text), 1, 8)), '01', 'GH')
            WHERE message_code IS NULL`,
        );
        await client.query("CREATE UNIQUE INDEX IF NOT EXISTS gifts_message_code_key ON gifts(message_code)");
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        // Usually a permissions problem: run the migration file manually instead.
        console.error(
          "[mesbo] Automatic schema upgrade failed; run the SQL files in database/migrations/.",
          error instanceof Error ? error.message : error,
        );
      } finally {
        client.release();
      }
    })();
  }
  return globalForPool.mesboSchemaReady;
}
