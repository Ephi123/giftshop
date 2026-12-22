import { emptyLook, type HomeLook, lookLimits } from "../homeLook";
import { ensureSchema, getDb } from "./db";
import { isPublicFileUrl, storePhoto } from "./storage";

// Looks for the home page (Admin → Home page). At most one is live.

export type HomeLookRow = { id: string; name: string; live: boolean; updatedAt: string; look: HomeLook };

const toLook = (content: Partial<HomeLook> | null): HomeLook => ({ ...emptyLook(), ...(content ?? {}) });

/** The live look, or null for the built-in one (anyone). */
export async function loadLiveLook(): Promise<HomeLook | null> {
  await ensureSchema();
  const row = (await getDb().query<{ content: Partial<HomeLook> }>("SELECT content FROM home_looks WHERE live")).rows[0];
  return row ? toLook(row.content) : null;
}

export async function listLooks(): Promise<HomeLookRow[]> {
  await ensureSchema();
  const rows = await getDb().query<{ id: string; name: string; live: boolean; updated_at: Date; content: Partial<HomeLook> }>(
    "SELECT id, name, live, updated_at, content FROM home_looks ORDER BY live DESC, updated_at DESC",
  );
  return rows.rows.map((row) => ({ id: row.id, name: row.name, live: row.live, updatedAt: row.updated_at.toISOString(), look: toLook(row.content) }));
}

/** New pictures go to cloud storage; pictures must be new, ours, or the ones the look already had. */
async function storePictures(look: HomeLook, before: HomeLook | null): Promise<HomeLook | string> {
  const images: HomeLook["images"] = {};
  for (const [slot, image] of Object.entries(look.images) as [keyof HomeLook["images"], NonNullable<HomeLook["images"][keyof HomeLook["images"]]>][]) {
    const kept = before?.images[slot]?.url === image.url;
    if (!image.url.startsWith("data:") && !kept && !isPublicFileUrl(image.url)) return "One of the pictures can't be used. Choose it again.";
    images[slot] = { ...image, url: image.url.startsWith("data:") ? await storePhoto(image.url, "home") : image.url };
  }
  return { ...look, images };
}

export async function createLook(name: string, look: HomeLook, adminId: string): Promise<{ id: string } | { error: string }> {
  await ensureSchema();
  const count = (await getDb().query<{ count: number }>("SELECT count(*)::int AS count FROM home_looks")).rows[0].count;
  if (count >= lookLimits.looks) return { error: `You can keep up to ${lookLimits.looks} looks. Delete one you no longer need.` };
  const stored = await storePictures(look, null);
  if (typeof stored === "string") return { error: stored };
  const row = await getDb().query<{ id: string }>(
    "INSERT INTO home_looks (name, content, updated_by) VALUES ($1, $2, $3) RETURNING id",
    [name, JSON.stringify(stored), adminId],
  );
  return { id: row.rows[0].id };
}

export async function updateLook(id: string, name: string, look: HomeLook, adminId: string): Promise<string | null> {
  await ensureSchema();
  const current = (await getDb().query<{ content: Partial<HomeLook> }>("SELECT content FROM home_looks WHERE id = $1", [id])).rows[0];
  if (!current) return "That look no longer exists.";
  const stored = await storePictures(look, toLook(current.content));
  if (typeof stored === "string") return stored;
  await getDb().query("UPDATE home_looks SET name = $2, content = $3, updated_at = now(), updated_by = $4 WHERE id = $1", [id, name, JSON.stringify(stored), adminId]);
  return null;
}

/** Makes one look live (or none: the built-in look). */
export async function setLiveLook(id: string | null): Promise<string | null> {
  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE home_looks SET live = false WHERE live");
    if (id) {
      const done = await client.query("UPDATE home_looks SET live = true WHERE id = $1", [id]);
      if (!done.rowCount) { await client.query("ROLLBACK"); return "That look no longer exists."; }
    }
    await client.query("COMMIT");
    return null;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteLook(id: string): Promise<string | null> {
  await ensureSchema();
  const done = await getDb().query("DELETE FROM home_looks WHERE id = $1 AND NOT live", [id]);
  return done.rowCount ? null : "Take this look off the home page before deleting it.";
}
