import { NextResponse } from "next/server";
import { registerEmailAccount } from "../../../lib/server/accounts";

type RegistrationBody = {
  name?: unknown;
  email?: unknown;
  password?: unknown;
};

export async function POST(request: Request) {
  let body: RegistrationBody;
  try {
    body = (await request.json()) as RegistrationBody;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body.name !== "string" ||
    typeof body.email !== "string" ||
    typeof body.password !== "string"
  ) {
    return NextResponse.json({ error: "Name, email, and password are required." }, { status: 400 });
  }
  try {
    const user = await registerEmailAccount(body.name, body.email, body.password);
    return NextResponse.json({ created: true, email: user.email }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Enter a valid email") ||
      error.message.startsWith("Enter your name") ||
      error.message.startsWith("Choose a password") ||
      error.message.includes("already uses this email") ||
      error.message.includes("admin email must be initialized")
    )) {
      return NextResponse.json({ error: error.message }, {
        status: error.message.includes("already uses this email") ? 409 : 400,
      });
    }
    return NextResponse.json({ error: "Your account could not be created." }, { status: 500 });
  }
}
