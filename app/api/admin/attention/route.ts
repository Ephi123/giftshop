import { NextResponse } from "next/server";
import { canAdmin } from "../../../lib/adminAccess";
import type { AdminAttention } from "../../../lib/adminAttention";
import { requireRoles } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";

// Admin → the "Needs you" counts and the numbers on the tabs, for the parts this admin may see.

export async function GET() {
  const access = await requireRoles("admin");
  if (!access.ok) return access.response;
  const can = (area: Parameters<typeof canAdmin>[1]) => canAdmin(access.session.user, area);
  try {
    await ensureSchema();
    const result = await getDb().query<Required<AdminAttention>>(
      `SELECT
         (SELECT count(*) FROM orders WHERE status = 'placed' AND payment_status IN ('paid', 'unpaid'))::int AS "newOrders",
         (SELECT count(*) FROM services JOIN service_owner_profiles owners ON owners.user_id = services.owner_id
           WHERE services.removed_at IS NULL AND services.approved_at IS NULL AND services.review_note IS NULL AND owners.active)::int AS "servicesWaiting",
         (SELECT count(*) FROM service_owner_profiles WHERE documents_status = 'waiting' AND active)::int AS "servicePapers",
         (SELECT count(*) FROM shop_withdrawals WHERE kind = 'service' AND status = 'requested')::int AS "serviceWithdrawals",
         (SELECT count(*) FROM products JOIN shop_owner_profiles owners ON owners.user_id = products.owner_id
           WHERE products.removed_at IS NULL AND products.approved_at IS NULL AND products.review_note IS NULL AND owners.active)::int AS "productsWaiting",
         (SELECT count(*) FROM shop_owner_profiles WHERE documents_status = 'waiting' AND active)::int AS "shopPapers",
         (SELECT count(*) FROM shop_withdrawals WHERE kind = 'shop' AND status = 'requested')::int AS "shopWithdrawals",
         (SELECT count(*) FROM owner_reports WHERE status = 'open')::int AS "reportsOpen",
         (SELECT count(*) FROM support_conversations WHERE status = 'open' AND waiting_on = 'support')::int AS "supportWaiting"`,
    );
    const all = result.rows[0];
    const counts: AdminAttention = {
      ...(can("orders") ? { newOrders: all.newOrders } : {}),
      ...(can("services") ? { servicesWaiting: all.servicesWaiting, servicePapers: all.servicePapers, serviceWithdrawals: all.serviceWithdrawals } : {}),
      ...(can("shops") ? { productsWaiting: all.productsWaiting, shopPapers: all.shopPapers, shopWithdrawals: all.shopWithdrawals } : {}),
      ...(can("reports") ? { reportsOpen: all.reportsOpen } : {}),
      ...(can("support") ? { supportWaiting: all.supportWaiting } : {}),
    };
    return NextResponse.json(counts, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Admin counts could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The counts could not be loaded." }, { status: 500 });
  }
}
