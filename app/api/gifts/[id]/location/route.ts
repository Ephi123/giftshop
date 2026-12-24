import { NextResponse } from "next/server";
import { findGiftRecipient, idPattern, locationGet, locationPut } from "../../../../lib/server/recipientLocation";

// The gift recipient confirms (or corrects) where the parcel should go: see recipientLocation.ts.

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  return locationGet(() => findGiftRecipient(request, id));
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  return locationPut(request, () => findGiftRecipient(request, id));
}
