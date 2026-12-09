import { NextResponse } from "next/server";
import { requireRoles } from "../../../../../lib/server/access";
import { getDb } from "../../../../../lib/server/db";

type GiftMediaRow = {
  media_data_base64: string;
  media_content_type: string;
  media_type: "video" | "audio";
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireRoles("customer");
  if (!access.ok) return access.response;

  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  }

  try {
    const result = await getDb().query<GiftMediaRow>(
      `SELECT gifts.media_data_base64, gifts.media_content_type, gifts.media_type
         FROM gifts
         JOIN orders ON orders.id = gifts.order_id
        WHERE gifts.id = $1 AND orders.customer_id = $2`,
      [id, access.session.user.id],
    );
    const gift = result.rows[0];
    if (!gift) return NextResponse.json({ error: "Gift not found." }, { status: 404 });
    if (!gift.media_content_type.startsWith(`${gift.media_type}/`)) {
      return NextResponse.json({ error: "Gift media is unavailable." }, { status: 500 });
    }

    const media = Buffer.from(gift.media_data_base64, "base64");
    return new Response(new Uint8Array(media), {
      headers: {
        "Content-Type": gift.media_content_type,
        "Content-Length": String(media.length),
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Gift media could not be loaded." }, { status: 500 });
  }
}
