import { NextResponse } from "next/server";
import { isUuid } from "../../../lib/services";
import { ensureSchema } from "../../../lib/server/db";
import { loadBookableService } from "../../../lib/server/services";

/** One service with all its photos. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "This service is no longer available." }, { status: 404 });
  try {
    await ensureSchema();
    const found = await loadBookableService(id);
    if (!found) return NextResponse.json({ error: "This service is no longer available." }, { status: 404 });
    // The owner's account and phone stay private until something is booked.
    const { ownerId: _ownerId, ownerPhone: _ownerPhone, ...service } = found;
    return NextResponse.json(service, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Service could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The services could not be loaded." }, { status: 500 });
  }
}
