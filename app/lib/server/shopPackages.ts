import type { PoolClient } from "pg";
import type { OwnerPackage, PackageForReview } from "../packages";
import { getDb } from "./db";
import { shopOwnerInCities } from "./adminCities";
import { loadPackages, savePackageItems, type PackageInput } from "./packages";
import { syncShown } from "./shopOwners";
import { storePhoto } from "./storage";

// Shop owners' packages of their own products, and Mesob's approval of them (like products).

type StateRow = { id: string; owner_active: boolean; approved_at: Date | null; review_note: string | null; updated_at: Date };

const stateOf = (row: StateRow) => ({
  ownerActive: row.owner_active,
  review: row.approved_at ? "approved" as const : row.review_note ? "not-approved" as const : "waiting" as const,
  reviewNote: row.review_note,
  updatedAt: row.updated_at.toISOString(),
});

const stateColumns = "packages.id::text, packages.owner_active, packages.approved_at, packages.review_note, packages.updated_at";

/** The owner's packages at their usual prices. */
export async function listOwnerPackages(ownerId: string): Promise<OwnerPackage[]> {
  const [packages, states] = await Promise.all([
    loadPackages(getDb(), { admin: true, owner: ownerId }),
    getDb().query<StateRow>(`SELECT ${stateColumns} FROM packages WHERE owner_id = $1`, [ownerId]),
  ]);
  return packages.flatMap((pkg) => {
    const state = states.rows.find((row) => row.id === pkg.id);
    return state ? [{ ...pkg, ...stateOf(state) }] : [];
  });
}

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

/** Adds a package, or changes the owner's own one; Mesob checks it before customers see it. False when it is gone. */
export async function saveOwnerPackage(ownerId: string, input: PackageInput, id?: string): Promise<boolean> {
  const image = await storePhoto(input.image, "packages");
  return inTransaction(async (client) => {
    const values = [ownerId, input.name, input.description, image, input.tag || null, input.price, input.allowBudget, input.active, input.fit];
    const saved = id
      ? await client.query<{ id: string }>(
        `UPDATE packages SET name = $2, description = $3, image_url = $4, tag = $5, price = $6, allow_budget = $7, owner_active = $8,
                gift_fit = COALESCE($9, gift_fit), approved_at = NULL, review_note = NULL, updated_at = now()
          WHERE id = $10 AND owner_id = $1 RETURNING id::text`,
        [...values, id],
      )
      : await client.query<{ id: string }>(
        `INSERT INTO packages (owner_id, name, description, image_url, tag, price, allow_budget, owner_active, gift_fit, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false) RETURNING id::text`,
        values,
      );
    if (!saved.rows[0]) return false;
    await savePackageItems(client, saved.rows[0].id, input.items);
    await syncShown(client, ownerId);
    await client.query(
      `INSERT INTO user_notifications (recipient_role, event_type, message)
       SELECT 'admin', 'package_submitted', business_name || $2 FROM shop_owner_profiles WHERE user_id = $1`,
      [ownerId, ` ${id ? "changed" : "added"} the package "${input.name}". Approve it in Admin → Shop owners.`],
    );
    return true;
  });
}

/** Shows or hides a package: no check by Mesob needed. */
export async function showOwnerPackage(ownerId: string, id: string, active: boolean): Promise<boolean> {
  const result = await getDb().query("UPDATE packages SET owner_active = $3 WHERE id = $1 AND owner_id = $2", [id, ownerId, active]);
  if (!result.rowCount) return false;
  await syncShown(getDb(), ownerId);
  return true;
}

/** Deletes a package. Orders that had it keep their own copy of what was in it. */
export async function removeOwnerPackage(ownerId: string, id: string): Promise<boolean> {
  return Boolean((await getDb().query("DELETE FROM packages WHERE id = $1 AND owner_id = $2", [id, ownerId])).rowCount);
}

/** Every shop owner's package for the admin, the ones waiting for approval first. */
/** cities: only shops in those delivery cities (an admin limited to cities). */
export async function listPackagesForReview(cities: string[] | null = null): Promise<PackageForReview[]> {
  const [packages, states] = await Promise.all([
    loadPackages(getDb(), { admin: true }),
    getDb().query<StateRow & { owner_name: string; owner_phone: string | null }>(
      `SELECT ${stateColumns}, users.display_name AS owner_name, profiles.phone_e164 AS owner_phone
         FROM packages JOIN app_users users ON users.id = packages.owner_id
         LEFT JOIN customer_profiles profiles ON profiles.user_id = packages.owner_id
        ${cities ? `WHERE ${shopOwnerInCities("packages.owner_id", "$1")}` : ""}
        ORDER BY packages.approved_at IS NOT NULL, packages.review_note IS NOT NULL, packages.updated_at`,
      cities ? [cities] : [],
    ),
  ]);
  return states.rows.flatMap((row) => {
    const pkg = packages.find((candidate) => candidate.id === row.id);
    return pkg ? [{ ...pkg, ...stateOf(row), ownerName: row.owner_name, ownerPhone: row.owner_phone || "" }] : [];
  });
}

/**
 * Approves a package, or sends it back with a reason (an approved one too: it leaves the shop).
 * Only the version the admin looked at: "changed" when the owner changed it since.
 */
export async function reviewPackage(id: string, version: Date, note: string | null): Promise<"" | "changed" | "missing"> {
  return inTransaction(async (client) => {
    const result = await client.query<{ owner_id: string; name: string }>(
      `UPDATE packages SET approved_at = CASE WHEN $3::text IS NULL THEN now() END, review_note = $3
        WHERE id = $1 AND owner_id IS NOT NULL AND date_trunc('milliseconds', updated_at) = $2
        RETURNING owner_id::text, name`,
      [id, version, note],
    );
    const pkg = result.rows[0];
    if (!pkg) {
      const exists = await client.query("SELECT 1 FROM packages WHERE id = $1 AND owner_id IS NOT NULL", [id]);
      return exists.rowCount ? "changed" : "missing";
    }
    await syncShown(client, pkg.owner_id);
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'package_reviewed', $2)",
      [pkg.owner_id, note === null
        ? `Your package "${pkg.name}" is approved: customers can buy it now.`
        : `Your package "${pkg.name}" isn't approved: ${note} Change it and save, and Mesob looks again.`],
    );
    return "";
  });
}
