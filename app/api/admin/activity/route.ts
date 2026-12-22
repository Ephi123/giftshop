import { NextResponse } from "next/server";
import { isActivityGroup } from "../../../lib/activity";
import { requireFullAdmin } from "../../../lib/server/access";
import { loadActivity } from "../../../lib/server/activity";
import { ensureSchema } from "../../../lib/server/db";

// Admin → Activity: everyone's activity, for the super admin only.

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const access = await requireFullAdmin();
  if (!access.ok) return access.response;
  const url = new URL(request.url);
  const group = url.searchParams.get("group") ?? "";
  const person = url.searchParams.get("person") ?? "";
  const before = url.searchParams.get("before") ?? "";
  if ((group && !isActivityGroup(group)) || (person && !uuid.test(person)) || (before && Number.isNaN(Date.parse(before)))) {
    return NextResponse.json({ error: "That filter isn't valid." }, { status: 400 });
  }
  try {
    await ensureSchema();
    return NextResponse.json(await loadActivity({
      group: isActivityGroup(group) ? group : undefined,
      personId: person || undefined,
      before: before || undefined,
    }));
  } catch (error) {
    console.error("Admin activity failed", error);
    return NextResponse.json({ error: "The activity could not be loaded." }, { status: 500 });
  }
}
