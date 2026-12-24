import { NextResponse } from "next/server";
import { checkMarkups } from "../../../lib/markups";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { loadMarkups, saveMarkups } from "../../../lib/server/markups";
import { notifyOwners } from "../../../lib/server/notify";

// Admin → Charges & shipping: Mesob's percent on top of shop owners' and service owners' prices.

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await loadMarkups(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Markups could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Mesob's percents could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const markups = checkMarkups(await request.json().catch(() => null));
  if ("error" in markups) return NextResponse.json({ error: markups.error }, { status: 400 });
  const client = await getDb().connect();
  try {
    await ensureSchema();
    await client.query("BEGIN");
    const before = await loadMarkups(client);
    await saveMarkups(markups, client);
    if (before.shopPercent !== markups.shopPercent) {
      await notifyOwners("shop", "fees_changed", `Mesob now adds ${markups.shopPercent}% to your products' prices for customers. You still get your own price.`, client);
    }
    if (before.servicePercent !== markups.servicePercent) {
      await notifyOwners("service", "fees_changed", `Mesob now adds ${markups.servicePercent}% to your services' prices for customers. You still get your own price.`, client);
    }
    await client.query("COMMIT");
    return NextResponse.json(markups);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[mesbo] Markups could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Mesob's percents could not be saved." }, { status: 500 });
  } finally {
    client.release();
  }
}
