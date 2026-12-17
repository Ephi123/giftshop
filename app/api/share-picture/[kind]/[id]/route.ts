import { NextResponse } from "next/server";
import { isShareKind } from "../../../../lib/share";
import { loadShared, shareJpeg } from "../../../../lib/server/sharing";

/** The picture of a product (in ?color=) or service, as a JPEG social networks can show. */
export async function GET(request: Request, context: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await context.params;
  const missing = () => NextResponse.json({ error: "Picture not found." }, { status: 404 });
  if (!isShareKind(kind)) return missing();
  try {
    const shared = await loadShared(kind, id, new URL(request.url).searchParams.get("color") || undefined);
    if (!shared?.picture) return missing();
    const jpeg = await shareJpeg(shared.picture);
    if (!jpeg) {
      // Never fetched from here: the reader is sent on to the picture's own address.
      return /^https:\/\//i.test(shared.picture) ? NextResponse.redirect(shared.picture, 302) : missing();
    }
    return new NextResponse(new Uint8Array(jpeg), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    console.error("[mesbo] Share picture could not be made:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The picture could not be loaded." }, { status: 500 });
  }
}
