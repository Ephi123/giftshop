import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf, serviceOwnerInCities, shopOwnerInCities } from "../../../lib/server/adminCities";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadBalance, type OwnerKind, withdrawalArea } from "../../../lib/server/withdrawals";

// Admin → Withdrawals, shop owners' (?kind=shop), service owners' (?kind=service) or dealers' (?kind=dealer): to send
// (waiting first), and the latest ones answered.

export async function GET(request: Request) {
  const asked = new URL(request.url).searchParams.get("kind");
  const kind: OwnerKind = asked === "service" || asked === "dealer" ? asked : "shop";
  const access = await requireAdmin(withdrawalArea(kind));
  if (!access.ok) return access.response;
  // An admin limited to cities sees the payouts of owners there (dealers aren't in a city).
  const cities = kind === "dealer" ? null : cityLimitOf(access.session);
  const inCities = !cities ? "" : `AND ${kind === "shop" ? shopOwnerInCities("withdrawals.owner_id", "$2") : serviceOwnerInCities("withdrawals.owner_id", "$2")}`;
  try {
    await ensureSchema();
    const result = await getDb().query<{ ownerId: string; status: string; balance?: number }>(
      `SELECT withdrawals.owner_id::text AS "ownerId", withdrawals.id::text, withdrawals.amount::float8 AS amount, withdrawals.method, withdrawals.account, withdrawals.account_name AS "accountName", withdrawals.status,
              withdrawals.note, withdrawals.transaction_ref AS "transactionRef", (withdrawals.receipt_base64 IS NOT NULL OR withdrawals.receipt_storage_key IS NOT NULL) AS "hasReceipt",
              withdrawals.created_at AS "requestedAt", withdrawals.decided_at AS "decidedAt",
              COALESCE(shops.business_name, services.business_name, users.display_name) AS "businessName", users.display_name AS "ownerName", profiles.phone_e164 AS "ownerPhone"
         FROM shop_withdrawals withdrawals
         LEFT JOIN shop_owner_profiles shops ON shops.user_id = withdrawals.owner_id AND withdrawals.kind = 'shop'
         LEFT JOIN service_owner_profiles services ON services.user_id = withdrawals.owner_id AND withdrawals.kind = 'service'
         JOIN app_users users ON users.id = withdrawals.owner_id
         LEFT JOIN customer_profiles profiles ON profiles.user_id = withdrawals.owner_id
        WHERE withdrawals.kind = $1 ${inCities}
        ORDER BY withdrawals.status = 'requested' DESC, withdrawals.created_at DESC
        LIMIT 60`,
      cities ? [kind, cities] : [kind],
    );
    // Waiting ones show the owner's balance now, so the admin sees what sending leaves.
    const balances = new Map<string, number>();
    for (const row of result.rows) {
      if (row.status !== "requested") continue;
      if (!balances.has(row.ownerId)) balances.set(row.ownerId, (await loadBalance(row.ownerId, kind)).balance);
      row.balance = balances.get(row.ownerId);
    }
    return NextResponse.json(result.rows, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Withdrawals could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Withdrawals could not be loaded." }, { status: 500 });
  }
}
