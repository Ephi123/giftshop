import { NextResponse } from "next/server";
import { checkCity } from "../../../lib/deliveryCities";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { listAllCities, saveCity } from "../../../lib/server/deliveryCities";

// Admin → Shipping: every delivery city, also the ones turned off, and adding one.

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return NextResponse.json(await listAllCities(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The delivery cities could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const checked = checkCity(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    await ensureSchema();
    const problem = await saveCity(checked.city);
    return problem ? NextResponse.json({ error: problem }, { status: 409 }) : NextResponse.json(await listAllCities(), { status: 201 });
  } catch (error) {
    console.error("[mesbo] City could not be added:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The city could not be saved." }, { status: 500 });
  }
}
