import { NextResponse } from "next/server";
import { checkSignupCode } from "../../../lib/server/accounts";
import { ensureSchema } from "../../../lib/server/db";

// Phone sign-up, step 2: confirm the SMS code before asking for a password.
// The code stays valid (for its 10 minutes) until the account is created.
export async function POST(request: Request) {
  let body: { phone?: unknown; code?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body.phone !== "string" || typeof body.code !== "string") {
    return NextResponse.json({ error: "Enter your phone number and the 6-digit code." }, { status: 400 });
  }
  try {
    await ensureSchema();
    const result = await checkSignupCode(body.phone, body.code.trim());
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ verified: true, existingAccount: result.existingAccount, hasPassword: result.hasPassword });
  } catch (error) {
    console.error("[mesbo] Phone code check failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "We couldn't check that code. Please try again." }, { status: 500 });
  }
}
