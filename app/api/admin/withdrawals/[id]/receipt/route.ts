import { NextResponse } from "next/server";
import { isUuid } from "../../../../../lib/services";
import { requireAdmin } from "../../../../../lib/server/access";
import { ensureSchema } from "../../../../../lib/server/db";
import { receiptResponse, withdrawalKind } from "../../../../../lib/server/withdrawals";

// The bill the admin attached to a sent withdrawal.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  await ensureSchema();
  const access = await requireAdmin((await withdrawalKind(id)) === "service" ? "services" : "shops");
  if (!access.ok) return access.response;
  return receiptResponse(id, null);
}
