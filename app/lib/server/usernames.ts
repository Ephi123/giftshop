import type { SellerKind } from "../sellers";
import { normalizeUsername, usernameLimits, usernameProblem } from "../usernames";
import { getDb } from "./db";

// Shop and service usernames (@abebe.crafts): one list for both kinds of page.

export type OwnUsername = { username: string | null; changeAfter: string | null };

/** The owner's username, and from when they may change it again (null: now). */
export async function ownUsername(kind: SellerKind, userId: string): Promise<OwnUsername> {
  const result = await getDb().query<{ username: string; change_after: Date | null }>(
    `SELECT username, CASE WHEN chosen AND changed_at > now() - make_interval(days => $3) THEN changed_at + make_interval(days => $3) END AS change_after
       FROM seller_usernames WHERE kind = $1 AND user_id = $2`,
    [kind, userId, usernameLimits.changeDays],
  );
  const row = result.rows[0];
  return { username: row?.username ?? null, changeAfter: row?.change_after?.toISOString() ?? null };
}

/** Whether someone else has it (an owner's own username is free for them). */
export async function usernameTaken(username: string, kind: SellerKind | null, userId: string | null): Promise<boolean> {
  const result = await getDb().query(
    "SELECT 1 FROM seller_usernames WHERE username = $1 AND NOT (kind = $2 AND user_id = $3)",
    [username, kind ?? "", userId ?? "00000000-0000-0000-0000-000000000000"],
  );
  return Boolean(result.rowCount);
}

/** Changes the owner's username; an error (and its HTTP status) when it can't be. */
export async function changeUsername(kind: SellerKind, userId: string, typed: unknown): Promise<{ error: string; status: number } | null> {
  const username = normalizeUsername(typed);
  const problem = usernameProblem(username);
  if (problem) return { error: problem, status: 400 };
  const now = await ownUsername(kind, userId);
  if (now.username === username) return null;
  if (now.changeAfter) return { error: `You changed your username recently. You can change it again on ${new Date(now.changeAfter).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Addis_Ababa" })}.`, status: 409 };
  if (await usernameTaken(username, kind, userId)) return { error: "That username is taken. Try another one.", status: 409 };
  try {
    await getDb().query(
      `INSERT INTO seller_usernames (username, kind, user_id, chosen) VALUES ($1, $2, $3, TRUE)
       ON CONFLICT (kind, user_id) DO UPDATE SET username = EXCLUDED.username, chosen = TRUE, changed_at = now()`,
      [username, kind, userId],
    );
  } catch (error) {
    // Someone took it at the same moment.
    if ((error as { code?: string }).code === "23505") return { error: "That username is taken. Try another one.", status: 409 };
    throw error;
  }
  return null;
}

/** When Mesob clears a page (a rude username too): back to one made from the business name. */
export async function resetUsername(kind: SellerKind, userId: string): Promise<string | null> {
  const db = getDb();
  await db.query("DELETE FROM seller_usernames WHERE kind = $1 AND user_id = $2 AND chosen", [kind, userId]);
  const table = kind === "shop" ? "shop_owner_profiles" : "service_owner_profiles";
  const result = await db.query<{ username: string }>(`SELECT mesob_new_username($1, user_id, business_name) AS username FROM ${table} WHERE user_id = $2`, [kind, userId]);
  return result.rows[0]?.username ?? null;
}
