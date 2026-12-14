import { NextResponse } from "next/server";
import { sellerPolicyVersion } from "../sellerPolicy";
import type { Pool, PoolClient } from "pg";
import { getDb } from "./db";
import { notifyAdmins } from "./notify";
import type { OwnerKind } from "./trust";

type Db = Pool | PoolClient;

// Which version of Mesbo's seller policy an owner agreed to. Until they agree to the current
// one they can't send papers or add products or services.

const profiles: Record<OwnerKind, string> = { shop: "shop_owner_profiles", service: "service_owner_profiles" };

export const policyNeeded = () =>
  NextResponse.json({ error: "Agree to Mesbo's seller policy first: open your page to read it." }, { status: 403 });

export async function policyAgreed(ownerId: string, kind: OwnerKind, db: Db = getDb()): Promise<boolean> {
  const result = await db.query(`SELECT 1 FROM ${profiles[kind]} WHERE user_id = $1 AND policy_version = $2`, [ownerId, sellerPolicyVersion]);
  return Boolean(result.rowCount);
}

type Owner = { ok: true; ownerId: string } | { ok: false; response: NextResponse };

export function policyRoutes(kind: OwnerKind, requireOwner: () => Promise<Owner>) {
  return {
    async GET() {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      const result = await getDb().query<{ agreedVersion: string | null; agreedAt: Date | null }>(
        `SELECT policy_version AS "agreedVersion", policy_agreed_at AS "agreedAt" FROM ${profiles[kind]} WHERE user_id = $1`, [owner.ownerId],
      );
      const row = result.rows[0];
      return NextResponse.json(
        { version: sellerPolicyVersion, agreedVersion: row?.agreedVersion ?? null, agreedAt: row?.agreedAt?.toISOString() ?? null },
        { headers: { "Cache-Control": "no-store" } },
      );
    },
    async POST(request: Request) {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      const body = await request.json().catch(() => null) as { version?: unknown } | null;
      // The page must have shown the current text.
      if (body?.version !== sellerPolicyVersion) {
        return NextResponse.json({ error: "Mesbo's seller policy has changed. Reload the page to read the new one." }, { status: 409 });
      }
      const agreed = await getDb().query<{ business_name: string; first: boolean }>(
        `UPDATE ${profiles[kind]} profile SET policy_version = $2, policy_agreed_at = now()
           FROM (SELECT policy_version AS before FROM ${profiles[kind]} WHERE user_id = $1) old
          WHERE profile.user_id = $1 RETURNING profile.business_name, old.before IS DISTINCT FROM $2 AS first`,
        [owner.ownerId, sellerPolicyVersion],
      );
      const row = agreed.rows[0];
      if (row?.first) {
        await notifyAdmins(`${kind}_policy_agreed`, `${row.business_name} agreed to Mesbo's seller policy. Their papers come next.`).catch(() => undefined);
      }
      return NextResponse.json({ agreed: true });
    },
  };
}
