import { NextResponse } from "next/server";
import { checkService, isUuid } from "../../../../lib/services";
import { requireServiceOwner } from "../../../../lib/server/serviceOwnerAccess";
import { removeService, saveService } from "../../../../lib/server/services";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: Context) {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "This service no longer exists." }, { status: 404 });
  const checked = checkService(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const problem = await saveService(access.ownerId, checked.service, id);
    return problem ? NextResponse.json({ error: problem }, { status: 409 }) : NextResponse.json({ saved: true });
  } catch (error) {
    console.error("[mesbo] Service could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The service could not be saved." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "This service no longer exists." }, { status: 404 });
  try {
    const problem = await removeService(access.ownerId, id);
    return problem ? NextResponse.json({ error: problem }, { status: 409 }) : NextResponse.json({ removed: true });
  } catch (error) {
    console.error("[mesbo] Service could not be removed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The service could not be deleted." }, { status: 500 });
  }
}
