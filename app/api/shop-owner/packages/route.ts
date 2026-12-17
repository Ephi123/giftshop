import { NextResponse } from "next/server";
import { getDb } from "../../../lib/server/db";
import { parsePackageInput } from "../../../lib/server/packages";
import { policyAgreed, policyNeeded } from "../../../lib/server/sellerPolicy";
import { requireShopOwner } from "../../../lib/server/shopOwners";
import { listOwnerPackages, saveOwnerPackage } from "../../../lib/server/shopPackages";
import { papersAccepted } from "../../../lib/server/trust";

// A shop owner's own packages: the list, and adding one. Mesob checks each before customers see it.

export async function GET() {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  try {
    return NextResponse.json(await listOwnerPackages(owner.ownerId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Shop owner's packages could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The packages could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const owner = await requireShopOwner();
  if (!owner.ok) return owner.response;
  if (!(await policyAgreed(owner.ownerId, "shop"))) return policyNeeded();
  if (!(await papersAccepted(owner.ownerId, "shop"))) {
    return NextResponse.json({ error: "Mesob needs to check your business licence and national ID first. Send them in the Papers tab." }, { status: 403 });
  }
  if (Number(request.headers.get("content-length") || 0) > 1_000_000) return NextResponse.json({ error: "This photo can't be used. Choose another one." }, { status: 413 });
  try {
    const checked = await parsePackageInput(getDb(), await request.json().catch(() => null), owner.ownerId);
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    await saveOwnerPackage(owner.ownerId, checked.input);
    return NextResponse.json({ saved: true }, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Shop owner's package could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The package could not be saved." }, { status: 500 });
  }
}
