import { NextResponse } from "next/server";
import { auth } from "../../../../../auth";
import { attachVerifiedPhone } from "../../../../lib/server/accounts";

type VerifyBody = {
  phone?: unknown;
  code?: unknown;
  name?: unknown;
};

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in before verifying a phone number." }, { status: 401 });
  }

  let body: VerifyBody;
  try {
    body = (await request.json()) as VerifyBody;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body.phone !== "string" ||
    typeof body.code !== "string" ||
    typeof body.name !== "string"
  ) {
    return NextResponse.json({ error: "Your name, phone number, and verification code are required." }, { status: 400 });
  }

  try {
    const verified = await attachVerifiedPhone(
      session.user.id,
      body.phone,
      body.code,
      body.name,
    );
    if (!verified) {
      return NextResponse.json({ error: "That code is invalid or expired." }, { status: 400 });
    }
    return NextResponse.json({ verified: true });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Enter a phone")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "We couldn't save the verified phone number. Try again." },
      { status: 500 },
    );
  }
}
