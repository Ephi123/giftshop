import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { loadKeepsakeTiers, saveKeepsakeTiers } from "../../../lib/server/keepsake";
import { checkKeepsakeTiers } from "../../../lib/keepsake";

// Admin → Charges & shipping: the epoxy QR keepsake's charge, in steps by the order's price.

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await loadKeepsakeTiers());
  } catch (error) {
    console.error("[mesbo] Keepsake charge could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The QR keepsake charge could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const tiers = checkKeepsakeTiers(await request.json().catch(() => null));
  if ("error" in tiers) return NextResponse.json({ error: tiers.error }, { status: 400 });
  try {
    await ensureSchema();
    await saveKeepsakeTiers(tiers);
    return NextResponse.json(tiers);
  } catch (error) {
    console.error("[mesbo] Keepsake charge could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The QR keepsake charge could not be saved." }, { status: 500 });
  }
}
