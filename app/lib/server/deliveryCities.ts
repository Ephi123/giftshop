import type { Pool, PoolClient } from "pg";
import type { AdminDeliveryCity, DeliveryCity, DeliveryCityInput } from "../deliveryCities";
import { getDb } from "./db";

const columns = `id::text, name, name_am AS "nameAm", latitude, longitude, radius_km::float8 AS "radiusKm"`;

/** The cities customers can have things delivered to now, in the order they were added. */
export async function loadDeliveryCities(db: Pool | PoolClient = getDb()): Promise<DeliveryCity[]> {
  return (await db.query<DeliveryCity>(`SELECT ${columns} FROM delivery_cities WHERE active ORDER BY created_at, name`)).rows;
}

export async function listAllCities(): Promise<AdminDeliveryCity[]> {
  return (await getDb().query<AdminDeliveryCity>(`SELECT ${columns}, active FROM delivery_cities ORDER BY created_at, name`)).rows;
}

const KEEP_ONE = "Keep at least one city turned on, or nobody can order.";

/** Adds a city, or with an id changes it. Says what is wrong, or "". */
export async function saveCity(city: DeliveryCityInput, id?: string): Promise<string> {
  return change(async (client) => {
    const taken = await client.query("SELECT 1 FROM delivery_cities WHERE lower(name) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid)", [city.name, id ?? null]);
    if (taken.rowCount) return "This city is already in the list.";
    const values = [city.name, city.nameAm, city.latitude, city.longitude, city.radiusKm, city.active];
    if (!id) {
      await client.query("INSERT INTO delivery_cities (name, name_am, latitude, longitude, radius_km, active) VALUES ($1, $2, $3, $4, $5, $6)", values);
      return "";
    }
    const updated = await client.query("UPDATE delivery_cities SET name = $1, name_am = $2, latitude = $3, longitude = $4, radius_km = $5, active = $6 WHERE id = $7", [...values, id]);
    return updated.rowCount ? "" : "City not found.";
  });
}

export async function removeCity(id: string): Promise<string> {
  return change(async (client) => ((await client.query("DELETE FROM delivery_cities WHERE id = $1", [id])).rowCount ? "" : "City not found."));
}

/** One change at a time, and never one that leaves no city to deliver to. */
async function change(work: (client: PoolClient) => Promise<string>): Promise<string> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query("LOCK TABLE delivery_cities IN SHARE ROW EXCLUSIVE MODE");
    let problem = await work(client);
    if (!problem && !(await client.query("SELECT 1 FROM delivery_cities WHERE active LIMIT 1")).rowCount) problem = KEEP_ONE;
    await client.query(problem ? "ROLLBACK" : "COMMIT");
    return problem;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
