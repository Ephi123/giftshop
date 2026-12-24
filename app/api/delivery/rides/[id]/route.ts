import { NextResponse } from "next/server";
import { requireRoles } from "../../../../lib/server/access";
import { ensureSchema } from "../../../../lib/server/db";
import { advanceRide, type RideStep } from "../../../../lib/server/rides";

// The driver's next step on a ride: { step: picked_up | dropped_off | home_picked_up | home_dropped_off }.
const steps: RideStep[] = ["picked_up", "dropped_off", "home_picked_up", "home_dropped_off"];

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("delivery");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { step?: unknown } | null;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !steps.includes(body?.step as RideStep)) return NextResponse.json({ error: "Choose the ride's next step." }, { status: 400 });
  try {
    await ensureSchema();
    const problem = await advanceRide(access.session.user.id, id, body!.step as RideStep);
    if (problem) return NextResponse.json({ error: problem }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[mesbo] Ride step failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The ride couldn't be updated. Please try again." }, { status: 500 });
  }
}
