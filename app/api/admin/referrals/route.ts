import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadReferralSettings, saveReferralSettings } from "../../../lib/server/referrals";
import { checkReferralSettings } from "../../../lib/referrals";

// Admin → Charges & shipping → Refer a friend: on or off, the friend's discount, the reward.

async function stats() {
  const result = await getDb().query<{ invites: number; friends: number; rewards: number; used: number }>(
    `SELECT (SELECT count(*)::int FROM promo_codes WHERE referrer_id IS NOT NULL) AS invites,
            (SELECT count(*)::int FROM orders JOIN promo_codes p ON p.id = orders.promo_code_id
              WHERE p.referrer_id IS NOT NULL AND (orders.payment_status = 'paid' OR orders.status = 'delivered')) AS friends,
            (SELECT count(*)::int FROM promo_codes WHERE for_user_id IS NOT NULL) AS rewards,
            (SELECT count(*)::int FROM orders JOIN promo_codes p ON p.id = orders.promo_code_id
              WHERE p.for_user_id IS NOT NULL AND orders.payment_status IN ('paid', 'unpaid')) AS used`,
  );
  return result.rows[0];
}

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  await ensureSchema();
  return NextResponse.json({ settings: await loadReferralSettings(), stats: await stats() }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const settings = checkReferralSettings(await request.json().catch(() => null));
  if ("error" in settings) return NextResponse.json({ error: settings.error }, { status: 400 });
  try {
    await saveReferralSettings(settings);
    return NextResponse.json({ settings, stats: await stats() });
  } catch {
    return NextResponse.json({ error: "The settings couldn't be saved. Please try again." }, { status: 500 });
  }
}
