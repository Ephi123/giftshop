import { NextResponse } from "next/server";
import { ensureSchema } from "../../lib/server/db";
import { loadDeliveryCities } from "../../lib/server/deliveryCities";

/** The cities Mesob delivers to (anyone). */
export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json(await loadDeliveryCities(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The delivery cities could not be loaded." }, { status: 500 });
  }
}
