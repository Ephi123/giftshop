import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { loadSpendDiscount, saveSpendDiscount } from "../../../lib/server/spendDiscount";
import { checkSpendDiscount } from "../../../lib/spendDiscount";

// Admin → Charges & shipping: the spend discount (spend enough in one order, get a percent off).

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await loadSpendDiscount());
  } catch (error) {
    console.error("[mesbo] Spend discount could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The spend discount could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const settings = checkSpendDiscount(await request.json().catch(() => null));
  if ("error" in settings) return NextResponse.json({ error: settings.error }, { status: 400 });
  try {
    await ensureSchema();
    await saveSpendDiscount(settings);
    return NextResponse.json(settings);
  } catch (error) {
    console.error("[mesbo] Spend discount could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The spend discount could not be saved." }, { status: 500 });
  }
}
