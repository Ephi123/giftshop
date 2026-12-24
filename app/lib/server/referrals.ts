import { randomInt } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { giftCodeAlphabet } from "../giftCode";
import { defaultReferralSettings, inviteCodeStem, type MyInvite, type ReferralSettings } from "../referrals";
import { ensureSchema, getDb } from "./db";

// Refer a friend: each customer's invite code (a Mesob promo code with referrer_id), the checks at
// checkout (a first order only, not their own), and the inviter's reward once a friend's order is paid.

type Db = Pool | PoolClient;

export async function loadReferralSettings(db: Db = getDb()): Promise<ReferralSettings> {
  const result = await db.query<{ active: boolean; friend_percent: number; reward_percent: number; reward_days: number }>(
    "SELECT active, friend_percent, reward_percent, reward_days FROM referral_settings WHERE id");
  const row = result.rows[0];
  return row ? { active: row.active, friendPercent: row.friend_percent, rewardPercent: row.reward_percent, rewardDays: row.reward_days } : defaultReferralSettings;
}

export async function saveReferralSettings(settings: ReferralSettings): Promise<void> {
  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO referral_settings (id, active, friend_percent, reward_percent, reward_days, updated_at) VALUES (true, $1, $2, $3, $4, now())
       ON CONFLICT (id) DO UPDATE SET active = $1, friend_percent = $2, reward_percent = $3, reward_days = $4, updated_at = now()`,
      [settings.active, settings.friendPercent, settings.rewardPercent, settings.rewardDays],
    );
    // Every invite code gives the friend the new percent.
    await client.query("UPDATE promo_codes SET percent = $1 WHERE referrer_id IS NOT NULL", [settings.friendPercent]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const randomPart = (length: number) => Array.from({ length }, () => giftCodeAlphabet[randomInt(giftCodeAlphabet.length)]).join("");

/** The customer's invite code, made the first time they ask. */
async function ensureInviteCode(db: Db, userId: string, name: string, percent: number): Promise<string> {
  const found = await db.query<{ code: string }>("SELECT code FROM promo_codes WHERE referrer_id = $1", [userId]);
  if (found.rows[0]) return found.rows[0].code;
  const stem = inviteCodeStem(name.trim().split(/\s+/)[0] || "");
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = `${stem}${attempt < 4 ? randomInt(10, 100) : randomPart(4)}`.replace(/[^A-Z0-9]/g, "").slice(0, 16);
    const inserted = await db.query<{ code: string }>(
      `INSERT INTO promo_codes (code, owner_kind, owner_id, percent, referrer_id, created_by)
       VALUES ($1, 'mesob', NULL, $2, $3, $3) ON CONFLICT DO NOTHING RETURNING code`,
      [code, percent, userId],
    );
    if (inserted.rows[0]) return inserted.rows[0].code;
    const mine = await db.query<{ code: string }>("SELECT code FROM promo_codes WHERE referrer_id = $1", [userId]);
    if (mine.rows[0]) return mine.rows[0].code;
  }
  throw new Error("Could not make an invite code.");
}

/** Account → Invite friends: the code, how many friends ordered with it, and the rewards. */
export async function myInvite(userId: string, name: string): Promise<MyInvite> {
  await ensureSchema();
  const db = getDb();
  const settings = await loadReferralSettings(db);
  const existing = await db.query<{ code: string; id: string }>("SELECT code, id::text FROM promo_codes WHERE referrer_id = $1", [userId]);
  const code = existing.rows[0]?.code ?? (settings.active ? await ensureInviteCode(db, userId, name, settings.friendPercent) : null);
  const friends = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM orders JOIN promo_codes promos ON promos.id = orders.promo_code_id
      WHERE promos.referrer_id = $1 AND (orders.payment_status = 'paid' OR orders.status = 'delivered')`,
    [userId],
  );
  const rewards = await db.query<{ code: string; percent: number; ends_on: string | null; used: boolean; expired: boolean }>(
    `SELECT promos.code, promos.percent, to_char(promos.ends_on, 'YYYY-MM-DD') AS ends_on,
            EXISTS (SELECT 1 FROM orders WHERE orders.promo_code_id = promos.id AND orders.payment_status IN ('paid', 'unpaid', 'pending')) AS used,
            promos.ends_on IS NOT NULL AND promos.ends_on < (now() AT TIME ZONE 'Africa/Addis_Ababa')::date AS expired
       FROM promo_codes promos WHERE promos.for_user_id = $1 ORDER BY promos.created_at DESC LIMIT 50`,
    [userId],
  );
  return {
    active: settings.active, code, friendPercent: settings.friendPercent, rewardPercent: settings.rewardPercent, rewardDays: settings.rewardDays,
    friends: friends.rows[0]?.n ?? 0,
    rewards: rewards.rows.map((row) => ({ code: row.code, percent: row.percent, endsOn: row.ends_on, used: row.used, expired: row.expired })),
  };
}

/** Who invited, for the welcome on the shop (?invite=CODE): their first name and the percent. */
export async function publicInvite(code: string): Promise<{ name: string; percent: number } | null> {
  await ensureSchema();
  const db = getDb();
  const settings = await loadReferralSettings(db);
  if (!settings.active) return null;
  const result = await db.query<{ name: string | null; percent: number }>(
    `SELECT users.display_name AS name, promos.percent FROM promo_codes promos JOIN app_users users ON users.id = promos.referrer_id
      WHERE promos.code = $1 AND promos.active AND users.account_status = 'active'`,
    [code],
  );
  const row = result.rows[0];
  return row ? { name: (row.name || "").trim().split(/\s+/)[0] || "A friend", percent: row.percent } : null;
}

/** The rules of invite and reward codes for this buyer; null when they may use it. */
export async function referralRefusal(db: Db, promo: { referrerId: string | null; forUserId: string | null }, buyerId: string): Promise<string | null> {
  if (promo.forUserId && promo.forUserId !== buyerId) return "That code belongs to someone else's account.";
  if (!promo.referrerId) return null;
  if (promo.referrerId === buyerId) return "That's your own invite code. Share it with friends: they get the discount, and you get a reward.";
  const settings = await loadReferralSettings(db);
  if (!settings.active) return "Invite codes can't be used right now.";
  const before = await db.query("SELECT 1 FROM orders WHERE customer_id = $1 AND payment_status IN ('paid', 'unpaid') AND status <> 'cancelled' LIMIT 1", [buyerId]);
  if (before.rowCount) return "Invite codes are for a first order, and you've ordered before. Welcome back!";
  return null;
}

/**
 * Once a friend's first order with an invite code is paid (or delivered, when paid on delivery):
 * the inviter gets a one-time reward code, and a notification (email and Telegram too).
 */
export async function rewardReferrer(orderId: string): Promise<boolean> {
  await ensureSchema();
  const db = getDb();
  const found = await db.query<{ referrer_id: string; friend: string | null; order_number: string }>(
    `SELECT promos.referrer_id::text, friends.display_name AS friend, orders.order_number
       FROM orders JOIN promo_codes promos ON promos.id = orders.promo_code_id
       JOIN app_users friends ON friends.id = orders.customer_id
       JOIN app_users inviters ON inviters.id = promos.referrer_id AND inviters.account_status = 'active'
      WHERE orders.id = $1 AND promos.referrer_id IS NOT NULL AND promos.referrer_id <> orders.customer_id
        AND (orders.payment_status = 'paid' OR orders.status = 'delivered')
        AND NOT EXISTS (SELECT 1 FROM promo_codes rewards WHERE rewards.reward_for_order = orders.id)`,
    [orderId],
  );
  const row = found.rows[0];
  if (!row) return false;
  const settings = await loadReferralSettings(db);
  if (!settings.active) return false;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = `THANKS${randomPart(6)}`;
    const inserted = await db.query<{ code: string; ends: string }>(
      `INSERT INTO promo_codes (code, owner_kind, owner_id, percent, max_uses, ends_on, for_user_id, reward_for_order)
       VALUES ($1, 'mesob', NULL, $2, 1, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date + $3::int, $4, $5)
       ON CONFLICT DO NOTHING RETURNING code, to_char(ends_on, 'DD Mon YYYY') AS ends`,
      [code, settings.rewardPercent, settings.rewardDays, row.referrer_id, orderId],
    );
    const reward = inserted.rows[0];
    if (!reward) {
      // Someone else made it first (the same order), or the code was taken: try once more or stop.
      const done = await db.query("SELECT 1 FROM promo_codes WHERE reward_for_order = $1", [orderId]);
      if (done.rowCount) return false;
      continue;
    }
    const friend = (row.friend || "").trim().split(/\s+/)[0] || "A friend";
    await db.query(
      `INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am) VALUES ($1, 'referral_reward', $2, $3)`,
      [
        row.referrer_id,
        `🎁 ${friend} placed their first order with your invite! Thank you: here is ${settings.rewardPercent}% off your next order with the code ${reward.code} (until ${reward.ends}).`,
        `🎁 ${friend} በእርስዎ ግብዣ የመጀመሪያ ትዕዛዛቸውን አዘዙ! እናመሰግናለን፦ ለሚቀጥለው ትዕዛዝዎ ${settings.rewardPercent}% ቅናሽ በኮድ ${reward.code} (እስከ ${reward.ends})።`,
      ],
    );
    return true;
  }
  return false;
}
