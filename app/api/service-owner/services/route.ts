import { NextResponse } from "next/server";
import { checkService } from "../../../lib/services";
import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";
import { listOwnerServices, loadServiceSale, saveService } from "../../../lib/server/services";
import { papersAccepted } from "../../../lib/server/trust";
import { policyAgreed, policyNeeded } from "../../../lib/server/sellerPolicy";

// A service owner's own services and packages.

export async function GET() {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  try {
    const [services, sale] = await Promise.all([listOwnerServices(access.ownerId), loadServiceSale(access.ownerId)]);
    return NextResponse.json({ businessName: access.businessName, serviceType: access.serviceType, services, sale }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Owner services could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your services could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  if (!(await policyAgreed(access.ownerId, "service"))) return policyNeeded();
  if (!(await papersAccepted(access.ownerId, "service"))) {
    return NextResponse.json({ error: "Mesbo needs to check your business licence and national ID before you can add services. Send them in the Papers tab." }, { status: 403 });
  }
  const checked = checkService(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    const problem = await saveService(access.ownerId, checked.service);
    return problem ? NextResponse.json({ error: problem }, { status: 400 }) : NextResponse.json({ saved: true }, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Service could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The service could not be saved." }, { status: 500 });
  }
}
