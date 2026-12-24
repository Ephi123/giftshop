import { randomInt } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  type AdminDealer, type BagLine, type DealerCheck, type DealerMe, type DealerSettings, type DealerStatus,
  type PromoCheck, type PromoCode, type PromoInput, type PromoKind, normalizeCode, percentOf, promoDiscount,
} from "../dealers";
import { formatPrice } from "../shop";
import { getDb } from "./db";
import { notifyAdmins } from "./notify";
import { referralRefusal } from "./referrals";

// Dealers (approved by the admin) and promo codes (Mesob's, shop owners', service owners').
// See app/lib/dealers.ts for how the money is shared.

type Db = Pool | PoolClient;
type OwnerKind = "shop" | "service";
const profiles: Record<OwnerKind, string> = { shop: "shop_owner_profiles", service: "service_owner_profiles" };

// An order counts once it is paid, or placed to pay on delivery; it is ready once delivered,
// or once every booking in it is done.
const counted = "orders.payment_status IN ('paid', 'unpaid')";
const ready = `(orders.status = 'delivered' OR (EXISTS (SELECT 1 FROM service_bookings b WHERE b.order_id = orders.id)
  AND NOT EXISTS (SELECT 1 FROM service_bookings b WHERE b.order_id = orders.id AND b.status <> 'done')))`;

// ---------- Settings ----------

export async function loadDealerSettings(db: Db = getDb()): Promise<DealerSettings> {
  const result = await db.query<{ service: string; product: string }>(
    "SELECT service_percent::text AS service, product_percent::text AS product FROM dealer_settings WHERE id",
  );
  const row = result.rows[0];
  return { servicePercent: Number(row?.service ?? 0), productPercent: Number(row?.product ?? 0) };
}

export async function saveDealerSettings(settings: DealerSettings): Promise<void> {
  await getDb().query(
    `INSERT INTO dealer_settings (id, service_percent, product_percent, updated_at) VALUES (true, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET service_percent = EXCLUDED.service_percent, product_percent = EXCLUDED.product_percent, updated_at = now()`,
    [settings.servicePercent, settings.productPercent],
  );
}

export async function loadOwnerDealerPercent(kind: OwnerKind, ownerId: string): Promise<number> {
  const result = await getDb().query<{ percent: string }>(`SELECT dealer_percent::text AS percent FROM ${profiles[kind]} WHERE user_id = $1`, [ownerId]);
  return Number(result.rows[0]?.percent ?? 0);
}

export async function saveOwnerDealerPercent(kind: OwnerKind, ownerId: string, percent: number): Promise<void> {
  await getDb().query(`UPDATE ${profiles[kind]} SET dealer_percent = $2 WHERE user_id = $1`, [ownerId, percent]);
}

// ---------- Codes ----------

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A code nobody has: not a dealer's, not a promo code. */
async function codeTaken(code: string, db: Db): Promise<boolean> {
  const result = await db.query(
    "SELECT 1 FROM dealer_profiles WHERE code = $1 UNION ALL SELECT 1 FROM promo_codes WHERE code = $1 LIMIT 1",
    [code],
  );
  return Boolean(result.rowCount);
}

async function newDealerCode(name: string, db: Db): Promise<string> {
  // Up to 4 letters of their name, then random characters: easy to say, hard to guess.
  const start = name.toUpperCase().normalize("NFKD").replace(/[^A-Z]/g, "").slice(0, 4);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const tail = Array.from({ length: start.length >= 3 ? 4 : 7 }, () => alphabet[randomInt(alphabet.length)]).join("");
    const code = `${start.length >= 3 ? start : ""}${tail}`;
    if (!(await codeTaken(code, db))) return code;
  }
  throw new Error("Could not make a dealer code.");
}

// ---------- Dealers ----------

type DealerRow = { code: string; status: DealerStatus; how_share: string; note: string | null; applied_at: Date };

export async function loadDealerMe(userId: string): Promise<DealerMe> {
  const db = getDb();
  const result = await db.query<DealerRow>("SELECT code, status, how_share, note, applied_at FROM dealer_profiles WHERE user_id = $1", [userId]);
  const row = result.rows[0];
  if (!row) return { status: "none", settings: await loadDealerSettings(db) };
  const [settings, owners, earnings] = await Promise.all([
    loadDealerSettings(db),
    db.query<{ name: string; kind: "shop" | "service"; percent: string; page_id: string | null }>(
      `SELECT business_name AS name, 'shop' AS kind, dealer_percent::text AS percent, page_id::text FROM shop_owner_profiles WHERE active AND dealer_percent > 0
       UNION ALL
       SELECT business_name, 'service', dealer_percent::text, page_id::text FROM service_owner_profiles WHERE active AND dealer_percent > 0
       ORDER BY 3 DESC, 1 LIMIT 60`,
    ),
    db.query<{ order_number: string; placed_at: Date; amount: string; ready: boolean; counted: boolean }>(
      `SELECT orders.order_number, orders.placed_at, sum(earnings.amount)::text AS amount,
              bool_and(${ready}) AS ready, bool_and(${counted}) AS counted
         FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id
        WHERE earnings.dealer_id = $1 AND orders.payment_status <> 'pending'
        GROUP BY orders.id ORDER BY orders.placed_at DESC LIMIT 100`,
      [userId],
    ),
  ]);
  return {
    status: row.status,
    code: row.code,
    howShare: row.how_share,
    note: row.note,
    appliedAt: row.applied_at.toISOString(),
    settings,
    owners: owners.rows.map((owner) => ({ name: owner.name, kind: owner.kind, percent: Number(owner.percent), pageId: owner.page_id })),
    orders: earnings.rows.filter((item) => item.counted).length,
    // Order numbers are shortened: the dealer needn't know whose order it was.
    earnings: earnings.rows.map((item) => ({
      orderNumber: `…${item.order_number.slice(-4)}`,
      placedAt: item.placed_at.toISOString(),
      amount: Number(item.amount),
      ready: item.ready,
      counted: item.counted,
    })),
  };
}

/** Asks to become a dealer (again, after a refusal). */
export async function applyAsDealer(userId: string, howShare: string): Promise<{ ok: true } | { error: string; status: number }> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const user = await client.query<{ display_name: string }>("SELECT display_name FROM app_users WHERE id = $1 FOR UPDATE", [userId]);
    const name = user.rows[0]?.display_name || "";
    const before = await client.query<{ status: DealerStatus }>("SELECT status FROM dealer_profiles WHERE user_id = $1", [userId]);
    const status = before.rows[0]?.status;
    if (status === "approved") { await client.query("ROLLBACK"); return { error: "You are already a dealer.", status: 409 }; }
    if (status === "waiting") { await client.query("ROLLBACK"); return { error: "Your application is already waiting for Mesob.", status: 409 }; }
    if (status === "stopped") { await client.query("ROLLBACK"); return { error: "Mesob stopped your dealer account. Write to Mesob in Help to talk about it.", status: 403 }; }
    if (status === "refused") {
      await client.query(
        "UPDATE dealer_profiles SET status = 'waiting', how_share = $2, note = NULL, applied_at = now(), decided_at = NULL, decided_by = NULL WHERE user_id = $1",
        [userId, howShare],
      );
    } else {
      await client.query("INSERT INTO dealer_profiles (user_id, code, how_share) VALUES ($1, $2, $3)", [userId, await newDealerCode(name, client), howShare]);
    }
    await notifyAdmins("dealer_applied", `${name || "Someone"} asks to become a dealer. Answer in Admin → Dealers.`, client);
    await client.query("COMMIT");
    return { ok: true };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listAdminDealers(): Promise<AdminDealer[]> {
  const result = await getDb().query<AdminDealer & { appliedAt: Date }>(
    `SELECT dealers.user_id::text AS id, users.display_name AS name, profiles.phone_e164 AS phone, profiles.email,
            dealers.code, dealers.status, dealers.how_share AS "howShare", dealers.note, dealers.applied_at AS "appliedAt",
            COALESCE(money.orders, 0)::int AS orders, COALESCE(money.earned, 0)::float8 AS earned
       FROM dealer_profiles dealers
       JOIN app_users users ON users.id = dealers.user_id
       LEFT JOIN customer_profiles profiles ON profiles.user_id = dealers.user_id
       LEFT JOIN LATERAL (
         SELECT count(DISTINCT earnings.order_id) AS orders, sum(earnings.amount) AS earned
           FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id
          WHERE earnings.dealer_id = dealers.user_id AND ${counted}
       ) money ON true
      ORDER BY dealers.status = 'waiting' DESC, dealers.applied_at DESC
      LIMIT 500`,
  );
  return result.rows.map((row) => ({ ...row, appliedAt: row.appliedAt.toISOString() }));
}

export type DealerDecision = "approve" | "refuse" | "stop" | "restart";

const decisionStatus: Record<DealerDecision, { from: DealerStatus[]; to: DealerStatus }> = {
  approve: { from: ["waiting", "refused"], to: "approved" },
  refuse: { from: ["waiting"], to: "refused" },
  stop: { from: ["approved"], to: "stopped" },
  restart: { from: ["stopped"], to: "approved" },
};

export async function decideDealer(dealerId: string, decision: DealerDecision, note: string, adminId: string): Promise<boolean> {
  const { from, to } = decisionStatus[decision];
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ code: string }>(
      `UPDATE dealer_profiles SET status = $2, note = NULLIF($3, ''), decided_at = now(), decided_by = $4
        WHERE user_id = $1 AND status = ANY($5::text[]) RETURNING code`,
      [dealerId, to, note, adminId, from],
    );
    const code = result.rows[0]?.code;
    if (!code) { await client.query("ROLLBACK"); return false; }
    const why = note ? ` ${note}` : "";
    const [message, messageAm] = decision === "approve" || decision === "restart"
      ? [`You are a Mesob dealer! Open Earn as a dealer to copy your link, or press Share on any product: whoever buys through it earns you a share.${why}`,
        `የመሶብ ደላላ ሆነዋል! ሊንክዎን ለመቅዳት «በደላልነት ያግኙ»ን ይክፈቱ፣ ወይም በማንኛውም ምርት ላይ «አጋራ»ን ይጫኑ፤ በሱ የሚገዛ ሁሉ ድርሻ ያስገኝልዎታል።${why}`]
      : decision === "refuse"
        ? [`Mesob didn't approve your dealer application.${why}`, `መሶብ የደላላ ማመልከቻዎን አልተቀበለም።${why}`]
        : [`Mesob stopped your dealer account; your link no longer counts.${why}`, `መሶብ የደላላ መለያዎን አቁሟል፤ ሊንክዎ ከእንግዲህ አይሰራም።${why}`];
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am) VALUES ($1, 'dealer_decided', $2, $3)",
      [dealerId, message, messageAm],
    );
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** An approved dealer's code: who it is. */
export async function findDealer(code: string, db: Db = getDb()): Promise<{ userId: string; name: string } | null> {
  const normalized = normalizeCode(code);
  if (normalized.length < 4) return null;
  const result = await db.query<{ user_id: string; name: string }>(
    `SELECT dealers.user_id::text, users.display_name AS name FROM dealer_profiles dealers JOIN app_users users ON users.id = dealers.user_id
      WHERE dealers.code = $1 AND dealers.status = 'approved' AND users.account_status = 'active'`,
    [normalized],
  );
  const row = result.rows[0];
  return row ? { userId: row.user_id, name: row.name } : null;
}

export async function checkDealerCode(code: string): Promise<DealerCheck | null> {
  const dealer = await findDealer(code);
  // Their first name only.
  return dealer ? { code: normalizeCode(code), name: dealer.name.trim().split(/\s+/)[0] || "" } : null;
}

// ---------- Promo codes ----------

type PromoRow = {
  id: string; code: string; percent: number; max_uses: number | null; ends_on: string | null; active: boolean;
  uses: number; created_at: Date; owner_name: string | null; owner_kind: PromoKind;
};

const promoColumns = `promos.id::text, promos.code, promos.percent, promos.max_uses, to_char(promos.ends_on, 'YYYY-MM-DD') AS ends_on,
  promos.active, promos.created_at, promos.owner_kind,
  (SELECT count(*) FROM orders WHERE orders.promo_code_id = promos.id AND orders.payment_status IN ('paid', 'unpaid', 'pending'))::int AS uses,
  COALESCE(shops.business_name, services.business_name) AS owner_name`;
const promoTables = `promo_codes promos
  LEFT JOIN shop_owner_profiles shops ON shops.user_id = promos.owner_id AND promos.owner_kind = 'shop'
  LEFT JOIN service_owner_profiles services ON services.user_id = promos.owner_id AND promos.owner_kind = 'service'`;

const toPromo = (row: PromoRow, withOwner = false): PromoCode => ({
  id: row.id, code: row.code, percent: row.percent, maxUses: row.max_uses, endsOn: row.ends_on, active: row.active,
  uses: row.uses, createdAt: row.created_at.toISOString(),
  ...(withOwner ? { kind: row.owner_kind, ...(row.owner_name ? { ownerName: row.owner_name } : {}) } : {}),
});

/** Mesob's codes (owner null), or one owner's. */
export async function listPromoCodes(kind: PromoKind, ownerId: string | null): Promise<PromoCode[]> {
  const result = await getDb().query<PromoRow>(
    `SELECT ${promoColumns} FROM ${promoTables}
      WHERE promos.owner_kind = $1 AND promos.owner_id IS NOT DISTINCT FROM $2::uuid
        AND promos.referrer_id IS NULL AND promos.for_user_id IS NULL ORDER BY promos.active DESC, promos.created_at DESC LIMIT 200`,
    [kind, ownerId],
  );
  return result.rows.map((row) => toPromo(row));
}

/** For the admin: owners' codes too. */
export async function listOwnersPromoCodes(): Promise<PromoCode[]> {
  const result = await getDb().query<PromoRow>(
    `SELECT ${promoColumns} FROM ${promoTables} WHERE promos.owner_kind <> 'mesob' ORDER BY promos.active DESC, promos.created_at DESC LIMIT 200`,
  );
  return result.rows.map((row) => toPromo(row, true));
}

export async function createPromoCode(kind: PromoKind, ownerId: string | null, input: PromoInput, createdBy: string): Promise<{ id: string } | { error: string }> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    // One code at a time, so two can't take the same name.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mesob-codes'))");
    if (await codeTaken(input.code, client)) {
      await client.query("ROLLBACK");
      return { error: "That code is already used. Choose another." };
    }
    const result = await client.query<{ id: string }>(
      `INSERT INTO promo_codes (code, owner_kind, owner_id, percent, max_uses, ends_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text`,
      [input.code, kind, ownerId, input.percent, input.maxUses, input.endsOn, createdBy],
    );
    await client.query("COMMIT");
    return { id: result.rows[0].id };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Turns a code on or off; an owner only their own (the admin, any: kind null). */
export async function setPromoActive(id: string, active: boolean, owner: { kind: PromoKind; id: string | null } | null): Promise<boolean> {
  const result = await getDb().query(
    `UPDATE promo_codes SET active = $2 WHERE id = $1
        AND ($3::text IS NULL OR (owner_kind = $3 AND owner_id IS NOT DISTINCT FROM $4::uuid))`,
    [id, active, owner?.kind ?? null, owner?.id ?? null],
  );
  return Boolean(result.rowCount);
}

type FoundPromo = PromoCheck & { id: string; ownerUserId: string | null; referrerId: string | null; forUserId: string | null };

/** A promo code that can be used now, or why not. */
export async function findPromo(code: string, db: Db = getDb()): Promise<FoundPromo | { error: string }> {
  const normalized = normalizeCode(code);
  const result = await db.query<{
    id: string; code: string; percent: number; owner_kind: PromoKind; owner_id: string | null; active: boolean;
    ended: boolean; used_up: boolean; owner_on: boolean; owner_name: string | null; page_id: string | null;
    referrer_id: string | null; for_user_id: string | null;
  }>(
    `SELECT promos.id::text, promos.code, promos.percent, promos.owner_kind, promos.owner_id::text, promos.active,
            promos.referrer_id::text, promos.for_user_id::text,
            promos.ends_on IS NOT NULL AND promos.ends_on < (now() AT TIME ZONE 'Africa/Addis_Ababa')::date AS ended,
            promos.max_uses IS NOT NULL AND (SELECT count(*) FROM orders WHERE orders.promo_code_id = promos.id
              AND orders.payment_status IN ('paid', 'unpaid', 'pending')) >= promos.max_uses AS used_up,
            CASE promos.owner_kind WHEN 'mesob' THEN true ELSE COALESCE(shops.active, services.active, false) END AS owner_on,
            COALESCE(shops.business_name, services.business_name) AS owner_name,
            COALESCE(shops.page_id, services.page_id)::text AS page_id
       FROM ${promoTables} WHERE promos.code = $1`,
    [normalized],
  );
  const row = result.rows[0];
  if (!row || !row.active || !row.owner_on) return { error: "That promo code doesn't work. Check it and try again." };
  if (row.ended) return { error: "That promo code has ended." };
  if (row.used_up) return { error: "That promo code has been used up." };
  return {
    id: row.id, code: row.code, percent: row.percent, kind: row.owner_kind, ownerUserId: row.owner_id,
    referrerId: row.referrer_id, forUserId: row.for_user_id,
    ...(row.owner_kind !== "mesob" && row.page_id ? { ownerPageId: row.page_id } : {}),
    ...(row.owner_name ? { ownerName: row.owner_name } : {}),
  };
}

/** What checkout shows: the code without who owns it inside Mesob. */
export const promoForCheckout = ({ id: _id, ownerUserId: _owner, referrerId: _referrer, forUserId: _for, ...shown }: FoundPromo): PromoCheck => shown;

// ---------- At checkout ----------

export type OrderCodes = {
  promo: FoundPromo | null;
  discount: number;
  dealer: { userId: string; name: string } | null;
};

/**
 * The promo code's discount on the bag (lines carry owners' account ids), and the dealer, if any.
 * A dealer can't use their own code.
 */
export async function resolveOrderCodes(
  db: Db, input: { promoCode?: unknown; dealerCode?: unknown }, lines: BagLine[], buyerId: string,
): Promise<OrderCodes | { error: string }> {
  let promo: FoundPromo | null = null;
  let discount = 0;
  const promoCode = normalizeCode(input.promoCode);
  if (promoCode) {
    const found = await findPromo(promoCode, db);
    if ("error" in found) return found;
    // An invite code: a first order only, not their own; a reward code: only its owner.
    const refused = await referralRefusal(db, found, buyerId);
    if (refused) return { error: refused };
    discount = promoDiscount({ percent: found.percent, kind: found.kind, owner: found.ownerUserId }, lines);
    if (discount <= 0) return { error: `The promo code ${found.code} is for ${found.ownerName || "another seller"}'s items, and none are in your bag.` };
    promo = found;
  }
  let dealer: OrderCodes["dealer"] = null;
  const dealerCode = normalizeCode(input.dealerCode);
  if (dealerCode) {
    dealer = await findDealer(dealerCode, db);
    // A code that no longer works is simply not counted; their own code neither.
    if (dealer?.userId === buyerId) dealer = null;
  }
  return { promo, discount, dealer };
}

type ShareInput = {
  orderId: string;
  dealerId: string;
  serviceCharge: number;
  /** Mesob's own products in the bag (not owners'), after any Mesob promo code. */
  mesobAmount: number;
  /** What each owner earns from the order (account id), before any promo code of theirs. */
  owners: { kind: OwnerKind; id: string; amount: number }[];
  promo: FoundPromo | null;
};

/** Keeps what the dealer earns from this order, and who gives each part. */
export async function recordDealerEarnings(client: PoolClient, input: ShareInput): Promise<number> {
  const settings = await loadDealerSettings(client);
  const rows: { source: string; ownerId: string | null; base: number; percent: number }[] = [
    { source: "service_charge", ownerId: null, base: input.serviceCharge, percent: settings.servicePercent },
    { source: "mesob", ownerId: null, base: input.mesobAmount, percent: settings.productPercent },
  ];
  const ids = [...new Set(input.owners.map((owner) => `${owner.kind}:${owner.id}`))];
  for (const key of ids) {
    const [kind, id] = key.split(":") as [OwnerKind, string];
    const amount = input.owners.filter((owner) => owner.kind === kind && owner.id === id).reduce((sum, owner) => sum + owner.amount, 0);
    // The owner's own promo code lowers what they earn, so their dealer share too.
    const theirs = input.promo && input.promo.kind === kind && input.promo.ownerUserId === id;
    const base = theirs ? amount - percentOf(amount, input.promo!.percent) : amount;
    const percent = await client.query<{ percent: string }>(`SELECT dealer_percent::text AS percent FROM ${profiles[kind]} WHERE user_id = $1`, [id]);
    rows.push({ source: kind, ownerId: id, base, percent: Number(percent.rows[0]?.percent ?? 0) });
  }
  let total = 0;
  for (const row of rows) {
    const base = Math.max(0, Math.round(row.base * 100) / 100);
    const amount = percentOf(base, row.percent);
    if (amount < 0.01) continue;
    total += amount;
    await client.query(
      "INSERT INTO dealer_earnings (order_id, dealer_id, source, owner_id, base, percent, amount) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [input.orderId, input.dealerId, row.source, row.ownerId, base, row.percent, amount],
    );
  }
  return Math.round(total * 100) / 100;
}

/** Tells the dealer an order came with their code, once the order counts. */
export async function addDealerSaleNotification(client: PoolClient, orderId: string) {
  const result = await client.query<{ dealer_id: string; order_number: string; amount: string }>(
    `SELECT earnings.dealer_id::text, orders.order_number, sum(earnings.amount)::text AS amount
       FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id
      WHERE earnings.order_id = $1 GROUP BY earnings.dealer_id, orders.order_number`,
    [orderId],
  );
  for (const row of result.rows) {
    const amount = formatPrice(Number(row.amount));
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am) VALUES ($1, 'dealer_sale', $2, $3)",
      [row.dealer_id, `Someone ordered through your dealer link (…${row.order_number.slice(-4)}). You earn ${amount} once it is delivered.`,
        `አንድ ሰው በደላላ ሊንክዎ አዘዘ (…${row.order_number.slice(-4)})። ሲደርስ ${amount} ያገኛሉ።`],
    );
  }
}

// ---------- Money ----------

/** SQL for what a dealer earned, and the part that is ready ($1: the dealer). */
export const dealerEarnedSql = `SELECT COALESCE(sum(earnings.amount), 0) AS earned,
       COALESCE(sum(earnings.amount) FILTER (WHERE ${ready}), 0) AS ready
  FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id WHERE earnings.dealer_id = $1 AND ${counted}`;

/**
 * SQL for what an owner gives from their earnings ($1: the owner): dealers' shares of their items,
 * and their own promo codes' discounts. readyWhen says when each is final, like their sales.
 */
export function ownerGivesSql(kind: OwnerKind, readyWhen: string): string {
  return `SELECT COALESCE(sum(given.amount), 0) AS earned, COALESCE(sum(given.amount) FILTER (WHERE given.ready), 0) AS ready FROM (
    SELECT earnings.amount, ${readyWhen} AS ready FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id
     WHERE earnings.owner_id = $1 AND earnings.source = '${kind}' AND ${counted}
    UNION ALL
    SELECT orders.promo_discount, ${readyWhen} FROM orders
     WHERE orders.promo_owner_id = $1 AND orders.promo_owner_kind = '${kind}' AND orders.promo_discount > 0 AND ${counted}
  ) given`;
}

/** What an owner gave dealers and promo codes, for their dashboard. */
export async function ownerGiven(kind: OwnerKind, ownerId: string): Promise<{ dealers: number; promos: number; dealerOrders: number }> {
  const result = await getDb().query<{ dealers: number; promos: number; dealer_orders: number }>(
    `SELECT (SELECT COALESCE(sum(earnings.amount), 0) FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id
              WHERE earnings.owner_id = $1 AND earnings.source = $2 AND ${counted})::float8 AS dealers,
            (SELECT count(DISTINCT earnings.order_id) FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id
              WHERE earnings.owner_id = $1 AND earnings.source = $2 AND ${counted})::int AS dealer_orders,
            (SELECT COALESCE(sum(orders.promo_discount), 0) FROM orders
              WHERE orders.promo_owner_id = $1 AND orders.promo_owner_kind = $2 AND ${counted})::float8 AS promos`,
    [ownerId, kind],
  );
  const row = result.rows[0];
  return { dealers: row.dealers, promos: row.promos, dealerOrders: row.dealer_orders };
}
