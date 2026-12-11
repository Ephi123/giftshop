import { NextResponse } from "next/server";
import { checkServiceSale } from "../../../lib/services";
import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";
import { removeServiceSale, saveServiceSale } from "../../../lib/server/services";

// A service owner's own sale on their services.

export async function PUT(request: Request) {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  const checked = checkServiceSale(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const problem = await saveServiceSale(access.ownerId, checked.sale);
    return problem ? NextResponse.json({ error: problem }, { status: 400 }) : NextResponse.json({ sale: checked.sale });
  } catch (error) {
    console.error("[mesbo] Service sale could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The sale could not be saved." }, { status: 500 });
  }
}

export async function DELETE() {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  try {
    await removeServiceSale(access.ownerId);
    return NextResponse.json({ removed: true });
  } catch (error) {
    console.error("[mesbo] Service sale could not be deleted:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The sale could not be saved." }, { status: 500 });
  }
}
