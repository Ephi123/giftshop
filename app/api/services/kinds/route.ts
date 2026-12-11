import { NextResponse } from "next/server";
import { compareServiceTypes, type ServiceKinds } from "../../../lib/services";
import { ensureSchema } from "../../../lib/server/db";
import { listServices } from "../../../lib/server/services";

export const dynamic = "force-dynamic";

/** The kinds of services that can be booked now, for the menu (without photos, so it's quick). */
export async function GET() {
  try {
    await ensureSchema();
    const services = await listServices({ photos: false });
    const counts = new Map<string, number>();
    for (const service of services) counts.set(service.serviceType, (counts.get(service.serviceType) ?? 0) + 1);
    const answer: ServiceKinds = {
      kinds: [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => compareServiceTypes(a.type, b.type)),
      packages: services.filter((service) => service.includes.length > 0).length,
      onSale: services.filter((service) => service.regularPrice).length,
    };
    return NextResponse.json(answer, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Service kinds could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The services could not be loaded." }, { status: 500 });
  }
}
