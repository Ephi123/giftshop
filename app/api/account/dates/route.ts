import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { addDate, listDates } from "../../../lib/server/datesToRemember";
import { checkDateInput } from "../../../lib/datesToRemember";

// The signed-in customer's dates to remember (birthdays, anniversaries, holidays), soonest first.

export async function GET() {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  try {
    return NextResponse.json({ dates: await listDates(access.session.user.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Your dates could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const input = checkDateInput(await request.json().catch(() => null));
  if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });
  try {
    const saved = await addDate(access.session.user.id, input);
    if ("error" in saved) return NextResponse.json({ error: saved.error }, { status: 409 });
    return NextResponse.json(saved, { status: 201 });
  } catch {
    return NextResponse.json({ error: "This date couldn't be saved. Please try again." }, { status: 500 });
  }
}
