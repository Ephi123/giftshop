import { NextResponse } from "next/server";
import { checkLook, lookLimits } from "../../../../lib/homeLook";
import { requireAdmin } from "../../../../lib/server/access";
import { deleteLook, setLiveLook, updateLook } from "../../../../lib/server/homeLooks";

// One look: save it (PUT), put it on the home page (PATCH { live: true }), or delete it.

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nameOf = (value: unknown) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, lookLimits.name) : "";
type Context = { params: Promise<{ id: string }> };

async function lookId(context: Context) {
  const { id } = await context.params;
  return uuid.test(id) ? id : null;
}

export async function PUT(request: Request, context: Context) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const id = await lookId(context);
  if (!id) return NextResponse.json({ error: "That look no longer exists." }, { status: 404 });
  const body = await request.json().catch(() => null) as { name?: unknown; look?: unknown } | null;
  const name = nameOf(body?.name);
  if (!name) return NextResponse.json({ error: "Give the look a name, e.g. Genna." }, { status: 400 });
  const checked = checkLook(body?.look);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const problem = await updateLook(id, name, checked.look, access.session.user.id);
    return problem ? NextResponse.json({ error: problem }, { status: 400 }) : NextResponse.json({ saved: true });
  } catch (error) {
    console.error("[mesbo] Home look could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The look could not be saved." }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: Context) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const id = await lookId(context);
  if (!id) return NextResponse.json({ error: "That look no longer exists." }, { status: 404 });
  const body = await request.json().catch(() => null) as { live?: unknown } | null;
  if (body?.live !== true) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  try {
    const problem = await setLiveLook(id);
    return problem ? NextResponse.json({ error: problem }, { status: 404 }) : NextResponse.json({ saved: true });
  } catch (error) {
    console.error("[mesbo] Home look could not be put live:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The home page could not be changed." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const id = await lookId(context);
  if (!id) return NextResponse.json({ error: "That look no longer exists." }, { status: 404 });
  try {
    const problem = await deleteLook(id);
    return problem ? NextResponse.json({ error: problem }, { status: 400 }) : NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[mesbo] Home look could not be deleted:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The look could not be deleted." }, { status: 500 });
  }
}
