import { NextResponse } from "next/server";
import { auth } from "../../../../../../../auth";
import { ensureSchema, getDb } from "../../../../../../lib/server/db";
import { mediaResponse, verifyGiftReplyToken } from "../../../../../../lib/server/giftReplies";
import { redirectToPrivateFile } from "../../../../../../lib/server/storage";

// Plays a thank-you reply. Two people may watch it:
// - the gift sender, signed in to the account that placed the order, and
// - the recipient, holding the reply token from unlocking the message (?token=).

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ReplyRow = {
  media_data_base64: string | null;
  media_storage_key: string | null;
  media_content_type: string | null;
  media_type: "video" | "audio" | null;
  customer_id: string;
  seen_at: Date | null;
};

export async function GET(request: Request, context: { params: Promise<{ id: string; replyId: string }> }) {
  const { id, replyId } = await context.params;
  if (!idPattern.test(id) || !idPattern.test(replyId)) {
    return NextResponse.json({ error: "Message not found." }, { status: 404 });
  }
  const tokenOk = verifyGiftReplyToken(id, new URL(request.url).searchParams.get("token"));
  let senderId: string | null = null;
  if (!tokenOk) {
    const session = await auth();
    if (!session?.user?.id || session.user.accountStatus !== "active") {
      return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
    }
    senderId = session.user.id;
  }
  try {
    await ensureSchema();
    const result = await getDb().query<ReplyRow>(
      `SELECT replies.media_data_base64, replies.media_storage_key, replies.media_content_type, replies.media_type,
              orders.customer_id::text AS customer_id, replies.seen_at
         FROM gift_replies replies
         JOIN gifts ON gifts.id = replies.gift_id
         JOIN orders ON orders.id = gifts.order_id
        WHERE replies.id = $1 AND replies.gift_id = $2`,
      [replyId, id],
    );
    const reply = result.rows[0];
    if (!reply || (senderId !== null && reply.customer_id !== senderId)) {
      return NextResponse.json({ error: "Message not found." }, { status: 404 });
    }
    if (!reply.media_type || !(reply.media_data_base64 || reply.media_storage_key) || !reply.media_content_type) {
      return NextResponse.json({ error: "This thank-you has no recording." }, { status: 404 });
    }
    if (!reply.media_content_type.startsWith(`${reply.media_type}/`)) {
      return NextResponse.json({ error: "This message is unavailable." }, { status: 500 });
    }
    if (senderId !== null && !reply.seen_at) {
      await getDb().query("UPDATE gift_replies SET seen_at = now() WHERE id = $1 AND seen_at IS NULL", [replyId]).catch(() => undefined);
    }
    // In Cloudflare R2: the browser is sent on to a link that works for a few minutes.
    if (!reply.media_data_base64 && reply.media_storage_key) return await redirectToPrivateFile(reply.media_storage_key, { contentType: reply.media_content_type });
    return mediaResponse(request, Buffer.from(reply.media_data_base64 || "", "base64"), reply.media_content_type);
  } catch {
    return NextResponse.json({ error: "This message couldn't be loaded." }, { status: 500 });
  }
}
