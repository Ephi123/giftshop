import { Pool } from "pg";

const globalForPool = globalThis as typeof globalThis & { mesboPool?: Pool };

export function getDb(): Pool {
  if (globalForPool.mesboPool) return globalForPool.mesboPool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be configured for server-side data access.");
  }
  const ssl = process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined;
  const pool = new Pool({ connectionString, ssl, max: 10 });
  if (process.env.NODE_ENV !== "production") globalForPool.mesboPool = pool;
  return pool;
}
