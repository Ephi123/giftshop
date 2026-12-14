import { after, NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { siteOrigin } from "../../../lib/server/payments";
import { announceSale, loadAnnouncement, sendSaleEmails } from "../../../lib/server/saleAnnouncement";

// POST: tell customers about the sale (admins). Each customer is told once per sale;
// asking again only sends the emails that are still waiting.

export async function POST(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  const origin = siteOrigin(request);
  try {
    await ensureSchema();
    const { error } = await announceSale(origin);
    if (error) return NextResponse.json({ error }, { status: 409 });
    after(() => sendSaleEmails(origin));
    return NextResponse.json(await loadAnnouncement(origin));
  } catch (error) {
    console.error("[mesbo] Announcing the sale failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Customers could not be told about the sale. Please try again." }, { status: 500 });
  }
}
