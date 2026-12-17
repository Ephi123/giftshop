import { NextResponse } from "next/server";
import { checkCity } from "../../../../lib/deliveryCities";
import { isUuid } from "../../../../lib/services";
import { requireAdmin } from "../../../../lib/server/access";
import { ensureSchema } from "../../../../lib/server/db";
import { listAllCities, removeCity, saveCity } from "../../../../lib/server/deliveryCities";

type Context = { params: Promise<{ id: string }> };

async function answer(context: Context, work: (id: string) => Promise<string>) {
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "City not found." }, { status: 404 });
  try {
    await ensureSchema();
    const problem = await work(id);
    return problem ? NextResponse.json({ error: problem }, { status: 409 }) : NextResponse.json(await listAllCities());
  } catch (error) {
    console.error("[mesbo] City could not be changed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The city could not be saved." }, { status: 500 });
  }
}

/** Changes a city, or turns it on or off. Orders already placed go on as they are. */
export async function PUT(request: Request, context: Context) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const checked = checkCity(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  return answer(context, (id) => saveCity(checked.city, id));
}

export async function DELETE(_request: Request, context: Context) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  return answer(context, removeCity);
}
