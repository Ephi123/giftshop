import { NextResponse } from "next/server";
import { mediaResponse } from "../../../../../lib/server/giftReplies";
import { receivedGiftMedia, recipientPhone } from "../../../../../lib/server/receivedGifts";
import { redirectToPrivateFile } from "../../../../../lib/server/storage";

// The recording of a gift sent to the signed-in person's phone, once they've opened that gift.

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const phone = await recipientPhone();
  if (!phone) return NextResponse.json({ error: "Verify your phone to hear your gifts." }, { status: 401 });
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return NextResponse.json({ error: "Gift not found." }, { status: 404 });
  try {
    const gift = await receivedGiftMedia(phone, id);
    if (!gift) return NextResponse.json({ error: "Gift not found." }, { status: 404 });
    const inCloud = !gift.media_data_base64 && gift.media_storage_key && !gift.media_storage_key.startsWith("postgres:") ? gift.media_storage_key : null;
    if (!gift.media_type || !gift.media_content_type || !gift.media_content_type.startsWith(`${gift.media_type}/`) || !(gift.media_data_base64 || inCloud)) {
      return NextResponse.json({ error: "This gift has no recorded message." }, { status: 404 });
    }
    if (inCloud) return await redirectToPrivateFile(inCloud, { contentType: gift.media_content_type });
    return mediaResponse(request, Buffer.from(gift.media_data_base64 || "", "base64"), gift.media_content_type);
  } catch {
    return NextResponse.json({ error: "Gift media could not be loaded." }, { status: 500 });
  }
}
