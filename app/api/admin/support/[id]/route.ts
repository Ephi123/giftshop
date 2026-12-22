import { NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/access";
import { allowedInCities, cityLimitOf, conversationInCities } from "../../../../lib/server/adminCities";
import type { Session } from "next-auth";

/** Whether this admin's cities cover the conversation. */
const inMyCities = (session: Session, id: string) => allowedInCities(cityLimitOf(session),
  `EXISTS (SELECT 1 FROM support_conversations scope_c WHERE scope_c.id = $1::uuid AND ${conversationInCities("scope_c", "$2")})`, id);
import { ensureSchema } from "../../../../lib/server/db";
import { addStaffMessage, loadStaffConversation, updateStaffConversation } from "../../../../lib/server/support";
import { checkSupportText } from "../../../../lib/support";

// One support conversation, for the team. GET: it, with the customer and their latest orders.
// POST { message }: answer (it becomes yours if nobody had it). PATCH { assign?: "me" | id | null,
// status?: "open" | "closed" }.

type Context = { params: Promise<{ id: string }> };
const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const notFound = () => NextResponse.json({ error: "This conversation no longer exists." }, { status: 404 });
const failed = (error: unknown) => {
  console.error("[mesbo] Support (team) failed:", error instanceof Error ? error.message : error);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
};

export async function GET(_request: Request, context: Context) {
  const access = await requireAdmin("support");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  if (!(await inMyCities(access.session, id))) return notFound();
  try {
    await ensureSchema();
    const conversation = await loadStaffConversation(id);
    return conversation ? NextResponse.json(conversation, { headers: { "Cache-Control": "no-store" } }) : notFound();
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request, context: Context) {
  const access = await requireAdmin("support");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  if (!(await inMyCities(access.session, id))) return notFound();
  const text = checkSupportText(((await request.json().catch(() => null)) as { message?: unknown } | null)?.message);
  if ("error" in text) return NextResponse.json({ error: text.error }, { status: 400 });
  try {
    await ensureSchema();
    return (await addStaffMessage(access.session.user.id, id, text.body)) ? NextResponse.json({ sent: true }, { status: 201 }) : notFound();
  } catch (error) {
    return failed(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  const access = await requireAdmin("support");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  if (!(await inMyCities(access.session, id))) return notFound();
  const body = (await request.json().catch(() => null) ?? {}) as { assign?: unknown; status?: unknown };
  const change: { assign?: string | null; status?: "open" | "closed" } = {};
  if ("assign" in body) {
    if (body.assign !== null && body.assign !== "me" && !isUuid(body.assign)) return NextResponse.json({ error: "Choose someone on the support team." }, { status: 400 });
    change.assign = body.assign as string | null;
  }
  if ("status" in body) {
    if (body.status !== "open" && body.status !== "closed") return NextResponse.json({ error: "Choose open or closed." }, { status: 400 });
    change.status = body.status;
  }
  if (!Object.keys(change).length) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  try {
    await ensureSchema();
    const problem = await updateStaffConversation(access.session.user.id, id, change);
    return problem ? NextResponse.json({ error: problem }, { status: problem.startsWith("Choose") ? 400 : 404 }) : NextResponse.json({ saved: true });
  } catch (error) {
    return failed(error);
  }
}
