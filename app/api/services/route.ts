import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { listServices } from "../../lib/server/services";

export const dynamic = "force-dynamic";

/** Services and service packages customers can book. */
export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json(await listServices(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Services could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The services could not be loaded." }, { status: 500 });
  }
}
