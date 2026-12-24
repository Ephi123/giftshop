import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../lib/server/access";
import { ensureSchema } from "../../lib/server/db";
import { usernameTaken } from "../../lib/server/usernames";
import { normalizeUsername, usernameProblem } from "../../lib/usernames";

// My page: whether a username is free, while the owner types it. Signed in, 60 tries in 10 minutes.
const tries = new Map<string, number[]>();
function mayTry(userId: string) {
  const now = Date.now();
  const recent = (tries.get(userId) || []).filter((at) => now - at < 10 * 60_000);
  if (recent.length >= 60) return false;
  if (tries.size > 5000) tries.clear();
  tries.set(userId, [...recent, now]);
  return true;
}

export async function GET(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const params = new URL(request.url).searchParams;
  const username = normalizeUsername(params.get("name"));
  const kind = params.get("kind") === "service" ? "service" : "shop";
  const problem = usernameProblem(username);
  if (problem) return NextResponse.json({ available: false, problem });
  if (!mayTry(access.session.user.id)) return NextResponse.json({ error: "Too many tries. Wait a minute and try again." }, { status: 429 });
  await ensureSchema();
  const taken = await usernameTaken(username, kind, access.session.user.id);
  return NextResponse.json({ available: !taken, ...(taken ? { problem: "That username is taken. Try another one." } : {}) }, { headers: { "Cache-Control": "no-store" } });
}
