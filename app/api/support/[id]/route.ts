import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { addCustomerMessage, closeByCustomer, loadCustomerConversation } from "../../../lib/server/support";
import { checkSupportText } from "../../../lib/support";

// One of the signed-in person's support conversations. GET: it, with its messages (and marks the
// answers seen). POST { message }: write again. PATCH { status: "closed" }: it's solved.

type Context = { params: Promise<{ id: string }> };
const isUuid = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const notFound = () => NextResponse.json({ error: "This conversation wasn't found." }, { status: 404 });
const failed = (error: unknown) => {
  console.error("[mesbo] Support conversation failed:", error instanceof Error ? error.message : error);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
};

export async function GET(_request: Request, context: Context) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  try {
    await ensureSchema();
    const conversation = await loadCustomerConversation(access.session.user.id, id);
    return conversation ? NextResponse.json(conversation, { headers: { "Cache-Control": "no-store" } }) : notFound();
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request, context: Context) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  const text = checkSupportText(((await request.json().catch(() => null)) as { message?: unknown } | null)?.message);
  if ("error" in text) return NextResponse.json({ error: text.error }, { status: 400 });
  try {
    await ensureSchema();
    return (await addCustomerMessage(access.session.user.id, id, text.body)) ? NextResponse.json({ sent: true }, { status: 201 }) : notFound();
  } catch (error) {
    return failed(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  const body = await request.json().catch(() => null) as { status?: unknown } | null;
  if (body?.status !== "closed") return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  try {
    await ensureSchema();
    return (await closeByCustomer(access.session.user.id, id)) ? NextResponse.json({ closed: true }) : notFound();
  } catch (error) {
    return failed(error);
  }
}
