import { NextResponse } from "next/server";
import { isUuid, type ServiceDetails } from "../../../lib/services";
import { ensureSchema } from "../../../lib/server/db";
import { listReviews, loadBookableService } from "../../../lib/server/services";

/** One service with all its photos and what people said about it. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "This service is no longer available." }, { status: 404 });
  try {
    await ensureSchema();
    const found = await loadBookableService(id);
    if (!found) return NextResponse.json({ error: "This service is no longer available." }, { status: 404 });
    // The owner's account and phone stay private until something is booked, and so does how the price is shared.
    const { ownerId: _ownerId, ownerPhone: _ownerPhone, ownerShare: _share, adminFee: _fee, ...service } = found;
    const details: ServiceDetails = { ...service, reviews: await listReviews(id) };
    return NextResponse.json(details, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Service could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The services could not be loaded." }, { status: 500 });
  }
}
