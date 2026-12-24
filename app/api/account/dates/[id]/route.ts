import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../../lib/server/access";
import { removeDate } from "../../../../lib/server/datesToRemember";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return NextResponse.json({ error: "Date not found." }, { status: 404 });
  try {
    if (!(await removeDate(access.session.user.id, id))) return NextResponse.json({ error: "Date not found." }, { status: 404 });
    return NextResponse.json({ removed: true });
  } catch {
    return NextResponse.json({ error: "This date couldn't be removed. Please try again." }, { status: 500 });
  }
}
