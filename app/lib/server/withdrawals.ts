import type { Pool, PoolClient } from "pg";
import { NextResponse } from "next/server";
import { checkTransactionRef, checkWithdrawal, shopLimits, type ShopBalance, type ShopWithdrawal, type WithdrawalRequest } from "../shopOwners";
import { formatPrice } from "../shop";
import { checkFile, type CheckedFile } from "../trust";
import { getDb } from "./db";
import { dealerEarnedSql, ownerGivesSql } from "./dealers";
import { newKey, putFile, redirectToPrivateFile, storageEnabled } from "./storage";
import { sendWithdrawalCode, takeWithdrawalCode, withdrawalConfirmWays } from "./withdrawalCodes";

// Shop owners' and service owners' money: what they earned, and taking it out. Asking holds the
// amount (it can't be asked for twice); it leaves the balance when the admin sends it and enters
// the transaction number and the bill. Refused, it is free to ask for again.

type Db = Pool | PoolClient;
/** Whose money: a shop owner's, a service owner's or a dealer's. */
export type OwnerKind = "shop" | "service" | "dealer";
type Owner = { ok: true; ownerId: string } | { ok: false; response: NextResponse };

// Their name on the request, while their account may take money out (locked, one request at a time).
const ownerLock: Record<OwnerKind, string> = {
  shop: "SELECT business_name FROM shop_owner_profiles WHERE user_id = $1 AND active FOR UPDATE",
  service: "SELECT business_name FROM service_owner_profiles WHERE user_id = $1 AND active FOR UPDATE",
  dealer: `SELECT users.display_name AS business_name FROM dealer_profiles dealers JOIN app_users users ON users.id = dealers.user_id
            WHERE dealers.user_id = $1 AND dealers.status = 'approved' FOR UPDATE OF dealers`,
};
const turnedOff: Record<OwnerKind, string> = {
  shop: "Your shop account is turned off. Contact Mesob.",
  service: "Your service account is turned off. Contact Mesob.",
  dealer: "Your dealer account is stopped. Contact Mesob.",
};
const counted = "orders.payment_status IN ('paid', 'unpaid')";

/** What the owner earned, and the part of it they can take out now. */
export async function loadBalance(ownerId: string, kind: OwnerKind, db: Db = getDb()): Promise<ShopBalance> {
  // Shop: from delivered orders. Services: from bookings the owner finished. Dealers: from orders
  // with their code, once delivered (or their bookings done). Owners give dealers' shares and their
  // own promo codes' discounts out of what they earn.
  if (kind === "dealer") return balanceFrom(db, dealerEarnedSql, ownerId, kind);
  const gives = kind === "shop"
    ? ownerGivesSql("shop", "orders.status = 'delivered'")
    : ownerGivesSql("service", "EXISTS (SELECT 1 FROM service_bookings b WHERE b.order_id = orders.id AND b.owner_id = $1 AND b.status = 'done')");
  const salesSql = kind === "shop"
    ? `SELECT COALESCE(sum(sales.quantity * sales.owner_price), 0) AS earned,
              COALESCE(sum(sales.quantity * sales.owner_price) FILTER (WHERE orders.status = 'delivered'), 0) AS ready
         FROM shop_sales sales JOIN orders ON orders.id = sales.order_id WHERE sales.owner_id = $1 AND ${counted}`
    : `SELECT COALESCE(sum(COALESCE(booked.owner_price, booked.price)), 0) AS earned,
              COALESCE(sum(COALESCE(booked.owner_price, booked.price)) FILTER (WHERE booked.status = 'done'), 0) AS ready
         FROM service_bookings booked JOIN orders ON orders.id = booked.order_id WHERE booked.owner_id = $1 AND ${counted}`;
  return balanceFrom(db, `SELECT sales.earned - gives.earned AS earned, sales.ready - gives.ready AS ready FROM (${salesSql}) sales, (${gives}) gives`, ownerId, kind);
}

async function balanceFrom(db: Db, earnedSql: string, ownerId: string, kind: OwnerKind): Promise<ShopBalance> {
  const result = await db.query<{ earned: number; ready: number; withdrawn: number; requested: number }>(
    `SELECT money.earned::float8 AS earned, money.ready::float8 AS ready,
            COALESCE((SELECT sum(amount) FROM shop_withdrawals WHERE owner_id = $1 AND kind = $2 AND status = 'paid'), 0)::float8 AS withdrawn,
            COALESCE((SELECT sum(amount) FROM shop_withdrawals WHERE owner_id = $1 AND kind = $2 AND status = 'requested'), 0)::float8 AS requested
       FROM (${earnedSql}) money`,
    [ownerId, kind],
  );
  const row = result.rows[0];
  const cents = (value: number) => Math.round(value * 100) / 100;
  return {
    earned: cents(row.earned),
    balance: cents(row.ready - row.withdrawn),
    pending: cents(row.earned - row.ready),
    withdrawn: cents(row.withdrawn),
    requested: cents(row.requested),
    available: cents(row.ready - row.withdrawn - row.requested),
  };
}

export async function listWithdrawals(ownerId: string, kind: OwnerKind): Promise<ShopWithdrawal[]> {
  const result = await getDb().query<ShopWithdrawal & { requestedAt: Date; decidedAt: Date | null }>(
    `SELECT id::text, amount::float8 AS amount, method, account, account_name AS "accountName", status, note, transaction_ref AS "transactionRef",
            (receipt_base64 IS NOT NULL OR receipt_storage_key IS NOT NULL) AS "hasReceipt", created_at AS "requestedAt", decided_at AS "decidedAt"
       FROM shop_withdrawals WHERE owner_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT 100`,
    [ownerId, kind],
  );
  return result.rows.map((row) => ({ ...row, requestedAt: row.requestedAt.toISOString(), decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null }));
}

/** What's wrong with taking this much out now, or "". */
function balanceProblem(balance: ShopBalance, amount: number, kind: OwnerKind): string {
  if (amount <= balance.available + 1e-9) return "";
  if (balance.available >= shopLimits.withdrawal.min) return `You can withdraw up to ${formatPrice(balance.available)}.`;
  return kind === "service"
    ? "You can withdraw once you have at least 50 birr from finished bookings."
    : "You can withdraw once you have at least 50 birr from delivered orders.";
}

/** With the right code, asks for the withdrawal that code was sent for. Says what is wrong, or the amount. */
export async function confirmWithdrawal(ownerId: string, kind: OwnerKind, confirmationId: string, code: string): Promise<{ amount: number } | { error: string }> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    // One request at a time per owner, so two at once can't both spend the same balance.
    const owner = await client.query<{ business_name: string }>(ownerLock[kind], [ownerId]);
    if (!owner.rows[0]) {
      await client.query("ROLLBACK");
      return { error: turnedOff[kind] };
    }
    const taken = await takeWithdrawalCode(client, ownerId, kind, confirmationId, code);
    if ("error" in taken) {
      await client.query("COMMIT");
      return taken;
    }
    const { amount, method, account, accountName }: WithdrawalRequest = taken.request;
    const problem = balanceProblem(await loadBalance(ownerId, kind, client), amount, kind);
    if (problem) {
      await client.query("ROLLBACK");
      return { error: problem };
    }
    await client.query(
      "INSERT INTO shop_withdrawals (owner_id, kind, amount, method, account, account_name) VALUES ($1, $2, $3, $4, $5, $6)",
      [ownerId, kind, amount, method, account, accountName],
    );
    const where = `${method} ${account} (${accountName})`;
    await client.query(
      "INSERT INTO user_notifications (recipient_role, event_type, message) VALUES ('admin', $2, $1)",
      [`${kind === "dealer" ? `Dealer ${owner.rows[0].business_name}` : owner.rows[0].business_name} asks to withdraw ${formatPrice(amount)} to ${where}. Send it in Admin → Withdrawals.`, `${kind}_withdrawal_requested`],
    );
    // The owner hears of it too, in case it wasn't them.
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am) VALUES ($1, 'withdrawal_requested', $2, $3)",
      [ownerId, `You asked to withdraw ${formatPrice(amount)} to ${where}. If this wasn't you, change your password and contact Mesob now.`,
        `${formatPrice(amount)} ወደ ${where} ለማውጣት ጠይቀዋል። እርስዎ ካልሆኑ የይለፍ ቃልዎን ቀይረው መሶብን አሁኑኑ ያነጋግሩ።`],
    );
    await client.query("COMMIT");
    return { amount };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export type PayoutAnswer = { paid: true; transactionRef: string; receipt: CheckedFile; note: string } | { paid: false; note: string };

/** What the admin sends: sent (with the transaction number and the bill), or not sent (with why). */
export function checkPayout(value: unknown): PayoutAnswer | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const note = typeof raw.note === "string" ? raw.note.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (raw.paid === false) return note ? { paid: false, note } : { error: "Tell the owner why it wasn't sent." };
  if (raw.paid !== true) return { error: "Say whether the money was sent." };
  const transactionRef = checkTransactionRef(raw.transactionRef);
  if (!transactionRef) return { error: "Enter the transaction number from the bank or telebirr (4–60 letters and digits)." };
  const receipt = (typeof raw.receipt === "object" && raw.receipt !== null ? raw.receipt : {}) as Record<string, unknown>;
  if (!receipt.data) return { error: "Attach the bill: a photo or PDF of the transfer receipt." };
  const file = checkFile(receipt.fileName, receipt.data);
  if ("error" in file) return file;
  return { paid: true, transactionRef, receipt: file, note };
}

/** The part of Admin that sends each kind of withdrawal. */
export const withdrawalArea = (kind: OwnerKind | null) => (kind === "service" ? "services" : kind === "dealer" ? "dealers" : "shops");

/** The withdrawal's kind, so the right admins may answer it. */
export async function withdrawalKind(id: string): Promise<OwnerKind | null> {
  const result = await getDb().query<{ kind: OwnerKind }>("SELECT kind FROM shop_withdrawals WHERE id = $1", [id]);
  return result.rows[0]?.kind ?? null;
}

/** The admin sent the money, or refused (the amount goes back to the owner's balance). */
export async function decideWithdrawal(id: string, adminId: string, answer: PayoutAnswer): Promise<boolean> {
  const client = await getDb().connect();
  try {
    // With Cloudflare R2 set up, the bill goes there (private) and only its key stays here.
    const receiptKey = answer.paid && storageEnabled()
      ? await putFile("private", newKey("receipts", answer.receipt.contentType), Buffer.from(answer.receipt.base64, "base64"), answer.receipt.contentType)
      : null;
    await client.query("BEGIN");
    const paid = answer.paid;
    const result = await client.query<{ owner_id: string; amount: number; method: string; account: string }>(
      `UPDATE shop_withdrawals SET status = $2, note = NULLIF($3, ''), decided_at = now(), decided_by = $4,
              transaction_ref = $5, receipt_type = $6, receipt_name = $7, receipt_base64 = $8, receipt_storage_key = $9
        WHERE id = $1 AND status = 'requested' RETURNING owner_id::text, amount::float8 AS amount, method, account`,
      [id, paid ? "paid" : "rejected", answer.note, adminId,
        paid ? answer.transactionRef : null, paid ? answer.receipt.contentType : null, paid ? answer.receipt.fileName : null, paid && !receiptKey ? answer.receipt.base64 : null, receiptKey],
    );
    const row = result.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return false;
    }
    const kindOf = await client.query<{ kind: OwnerKind }>("SELECT kind FROM shop_withdrawals WHERE id = $1", [id]);
    const now = await loadBalance(row.owner_id, kindOf.rows[0].kind, client);
    await client.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'withdrawal_decided', $2)",
      [row.owner_id, paid
        ? `Mesob sent your ${formatPrice(row.amount)} to ${row.method} ${row.account}. Transaction number: ${answer.transactionRef}. Your balance is now ${formatPrice(now.balance)}.${answer.note ? ` ${answer.note}` : ""}`
        : `Your withdrawal of ${formatPrice(row.amount)} wasn't sent; you can ask for it again. ${answer.note}`],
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

/** The bill of a sent withdrawal, shown in the browser, never run as a page. */
export async function receiptResponse(id: string, ownerId: string | null) {
  const result = await getDb().query<{ receipt_type: string; receipt_base64: string | null; receipt_storage_key: string | null; transaction_ref: string }>(
    `SELECT receipt_type, receipt_base64, receipt_storage_key, transaction_ref FROM shop_withdrawals
      WHERE id = $1 AND (receipt_base64 IS NOT NULL OR receipt_storage_key IS NOT NULL) AND ($2::uuid IS NULL OR owner_id = $2::uuid)`,
    [id, ownerId],
  );
  const row = result.rows[0];
  if (!row) return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  const extension = row.receipt_type === "application/pdf" ? "pdf" : "jpg";
  const fileName = `bill-${row.transaction_ref.replace(/[^A-Z0-9-]/g, "")}.${extension}`;
  // In Cloudflare R2: the browser is sent on to a link that works for a few minutes.
  if (!row.receipt_base64 && row.receipt_storage_key) return redirectToPrivateFile(row.receipt_storage_key, { contentType: row.receipt_type, fileName });
  return new NextResponse(Buffer.from(row.receipt_base64 || "", "base64"), {
    headers: {
      "Content-Type": row.receipt_type,
      "Content-Disposition": `inline; filename="${fileName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** The owner's own money routes: the balance and their withdrawals, asking for more, and a bill. */
export function ownerMoneyRoutes(kind: OwnerKind, requireOwner: () => Promise<Owner>) {
  return {
    async GET() {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      try {
        const [balance, withdrawals, confirm] = await Promise.all([loadBalance(owner.ownerId, kind), listWithdrawals(owner.ownerId, kind), withdrawalConfirmWays(owner.ownerId)]);
        return NextResponse.json({ balance, withdrawals, confirm }, { headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        console.error("[mesbo] Withdrawals could not be loaded:", error instanceof Error ? error.message : error);
        return NextResponse.json({ error: "Your balance could not be loaded." }, { status: 500 });
      }
    },
    async POST(request: Request) {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      const body: unknown = await request.json().catch(() => null);
      const raw = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
      try {
        // Step 2: the code, which brings back the withdrawal it was sent for.
        if (raw.step === "confirm") {
          const id = typeof raw.confirmationId === "string" ? raw.confirmationId : "";
          const code = typeof raw.code === "string" ? raw.code.trim() : "";
          if (!isUuid(id) || !/^\d{6}$/.test(code)) return NextResponse.json({ error: "The verification code is exactly 6 digits." }, { status: 400 });
          const done = await confirmWithdrawal(owner.ownerId, kind, id, code);
          return "error" in done ? NextResponse.json({ error: done.error }, { status: 400 }) : NextResponse.json({ requested: true }, { status: 201 });
        }
        // Step 1: where the money goes, and the password. Nothing is asked for until the code comes back.
        const checked = checkWithdrawal(raw);
        if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
        const problem = balanceProblem(await loadBalance(owner.ownerId, kind), checked.amount, kind);
        if (problem) return NextResponse.json({ error: problem }, { status: 400 });
        const sent = await sendWithdrawalCode(owner.ownerId, kind, checked, typeof raw.password === "string" ? raw.password : "", raw.channel === "email" ? "email" : "sms");
        return "error" in sent ? NextResponse.json({ error: sent.error }, { status: 400 }) : NextResponse.json(sent, { headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        console.error("[mesbo] Withdrawal could not be requested:", error instanceof Error ? error.message : error);
        return NextResponse.json({ error: "The withdrawal could not be requested." }, { status: 500 });
      }
    },
    async receipt(_request: Request, context: { params: Promise<{ id: string }> }) {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      const { id } = await context.params;
      if (!isUuid(id)) return NextResponse.json({ error: "Bill not found." }, { status: 404 });
      return receiptResponse(id, owner.ownerId);
    },
  };
}
