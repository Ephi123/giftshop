import { NextResponse } from "next/server";
import { findOrderRecipient, idPattern, locationGet, locationPut } from "../../../../lib/server/recipientLocation";

// The recipient of an order sent as a gift without a gift message confirms (or corrects) where it
// should go, from the link in their "a gift is coming" SMS (/m/<code> sets the cookie for the order).

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  return locationGet(() => findOrderRecipient(request, id));
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  return locationPut(request, () => findOrderRecipient(request, id));
}
