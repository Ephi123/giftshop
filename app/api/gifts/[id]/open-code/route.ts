import { NextResponse } from "next/server";
import { ensureSchema, getDb } from "../../../../lib/server/db";
import { createGiftOpenCode, discardGiftOpenCode, maskPhone, openCode } from "../../../../lib/server/giftAccess";
import { giftOrderStatusSql } from "../../../../lib/server/services";
import { sendSms } from "../../../../lib/server/sms";

// After delivery, the recipient scans the QR on the parcel and taps "Text me the
// code": we text a 6-digit code to the phone number the gift was addressed to.
// Typing it on the gift page opens the gift message.

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idPattern.test(id)) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
  try {
    await ensureSchema();
    const found = await getDb().query<{ phone: string; status: string; sender_name: string }>(
      `SELECT deliveries.phone, ${giftOrderStatusSql} AS status, senders.display_name AS sender_name
         FROM gifts
         JOIN orders ON orders.id = gifts.order_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         JOIN app_users senders ON senders.id = orders.customer_id
        WHERE gifts.id = $1 AND orders.payment_status IN ('paid', 'unpaid')`,
      [id],
    );
    const gift = found.rows[0];
    if (!gift) return NextResponse.json({ error: "This gift link isn't valid." }, { status: 404 });
    if (gift.status !== "delivered") {
      return NextResponse.json({ error: "Your gift isn't delivered yet. You can open it once it arrives." }, { status: 409 });
    }

    const client = await getDb().connect();
    let code = "";
    try {
      await client.query("BEGIN");
      const created = await createGiftOpenCode(client, id);
      await client.query("COMMIT");
      if ("limited" in created) {
        return NextResponse.json({ error: "We've sent several codes already. Please wait 15 minutes and try again." }, { status: 429 });
      }
      if ("wait" in created) {
        return NextResponse.json({ error: `Please wait ${created.wait} seconds before asking for a new code.`, wait: created.wait }, { status: 429 });
      }
      code = created.code;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    const sender = gift.sender_name.trim().split(/\s+/)[0] || "your sender";
    try {
      const sent = await sendSms(
        gift.phone,
        `Mesbo: your code to open ${sender}'s gift message is ${code}. It expires in ${openCode.lifetimeMinutes} minutes. Don't share it with anyone.`,
      );
      return NextResponse.json({
        sent: true,
        phoneHint: maskPhone(gift.phone),
        resendAfter: openCode.resendAfterSeconds,
        ...(sent.mocked && process.env.NODE_ENV !== "production" ? { demoCode: code } : {}),
      });
    } catch {
      const cleanup = await getDb().connect();
      try { await discardGiftOpenCode(cleanup, id, code); } finally { cleanup.release(); }
      return NextResponse.json({ error: "We couldn't text the code. Please try again in a moment." }, { status: 502 });
    }
  } catch (error) {
    console.error("[mesbo] Gift open code failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "We couldn't text the code. Please try again in a moment." }, { status: 500 });
  }
}
