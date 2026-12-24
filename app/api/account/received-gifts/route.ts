import { NextResponse } from "next/server";
import { ensureSchema } from "../../../lib/server/db";
import { listReceivedGifts, recipientPhone } from "../../../lib/server/receivedGifts";

// Gift messages → Sent to you: every gift sent to the signed-in person's verified phone.

export async function GET() {
  const phone = await recipientPhone();
  if (!phone) return NextResponse.json({ phoneNeeded: true, gifts: [] }, { headers: { "Cache-Control": "no-store" } });
  try {
    await ensureSchema();
    return NextResponse.json({ gifts: await listReceivedGifts(phone) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Received gifts failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your gifts couldn't be loaded." }, { status: 500 });
  }
}
