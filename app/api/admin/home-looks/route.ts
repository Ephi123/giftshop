import { NextResponse } from "next/server";
import { checkLook, lookLimits } from "../../../lib/homeLook";
import { requireAdmin } from "../../../lib/server/access";
import { createLook, listLooks, setLiveLook } from "../../../lib/server/homeLooks";

// Admin → Home page: the looks (GET), a new one (POST), or the built-in look back on the page (PATCH { live: null }).

const nameOf = (value: unknown) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, lookLimits.name) : "";

export async function GET() {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    return NextResponse.json({ looks: await listLooks() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Home looks could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The looks could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { name?: unknown; look?: unknown } | null;
  const name = nameOf(body?.name);
  if (!name) return NextResponse.json({ error: "Give the look a name, e.g. Genna." }, { status: 400 });
  const checked = checkLook(body?.look);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const made = await createLook(name, checked.look, access.session.user.id);
    return "error" in made ? NextResponse.json(made, { status: 400 }) : NextResponse.json(made, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Home look could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The look could not be saved." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { live?: unknown } | null;
  if (body?.live !== null) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  try {
    await setLiveLook(null);
    return NextResponse.json({ saved: true });
  } catch (error) {
    console.error("[mesbo] Home look could not be changed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The home page could not be changed." }, { status: 500 });
  }
}
