import { NextResponse } from "next/server";
import { auth } from "../../../../auth";
import { sendPhoneVerification } from "../../../lib/server/accounts";
import { getDb } from "../../../lib/server/db";

type ChallengeBody = {
  phone?: unknown;
  name?: unknown;
  purpose?: unknown;
};

export async function POST(request: Request) {
  let body: ChallengeBody;
  try {
    body = (await request.json()) as ChallengeBody;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body.phone !== "string" ||
    typeof body.name !== "string" ||
    (body.purpose !== "signup" && body.purpose !== "profile")
  ) {
    return NextResponse.json({ error: "A name, phone number, and valid purpose are required." }, { status: 400 });
  }

  let userId: string | undefined;
  if (body.purpose === "profile") {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Sign in before verifying a phone number." }, { status: 401 });
    }
    userId = session.user.id;
  }

  try {
    const result = await sendPhoneVerification(
      body.phone,
      body.name,
      body.purpose,
      userId,
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith("Enter a phone") ||
        error.message.includes("full name") ||
        error.message.includes("already connected") ||
        error.message.includes("wait before"))
    ) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "We couldn't send a verification code. Check SMS configuration and try again." },
      { status: 502 },
    );
  }
}
