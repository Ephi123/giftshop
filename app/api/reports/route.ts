import { NextResponse } from "next/server";
import { checkReport } from "../../lib/trust";
import { requireRoles } from "../../lib/server/access";
import { ensureSchema } from "../../lib/server/db";
import { createReport } from "../../lib/server/trust";

// A customer reports a shop owner or service owner from one of their orders. The admin sees it
// in Admin → Reports and tells the customer what was done.
export async function POST(request: Request) {
  const access = await requireRoles("customer");
  if (!access.ok) return access.response;
  const checked = checkReport(await request.json().catch(() => null));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    await ensureSchema();
    const problem = await createReport(access.session.user.id, checked);
    if (problem) return NextResponse.json({ error: problem.error }, { status: problem.status });
    return NextResponse.json({ reported: true }, { status: 201 });
  } catch (error) {
    console.error("[mesbo] Report could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your report could not be sent. Please try again." }, { status: 500 });
  }
}
