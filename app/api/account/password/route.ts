import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { changeAccountPassword } from "../../../lib/server/accounts";

type PasswordBody = {
  currentPassword?: unknown;
  newPassword?: unknown;
};

export async function POST(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { session } = access;
  let body: PasswordBody;
  try {
    body = (await request.json()) as PasswordBody;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    (body.currentPassword !== undefined && typeof body.currentPassword !== "string") ||
    typeof body.newPassword !== "string"
  ) {
    return NextResponse.json({ error: "Enter your current and new passwords." }, { status: 400 });
  }
  try {
    await changeAccountPassword(
      session.user.id,
      typeof body.currentPassword === "string" ? body.currentPassword : "",
      body.newPassword,
      session.user.mustChangePassword,
    );
    return NextResponse.json({ updated: true });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Choose a new password") ||
      error.message.includes("current password is incorrect") ||
      error.message.includes("Add an email address")
    )) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: "Your password could not be changed." }, { status: 500 });
  }
}
