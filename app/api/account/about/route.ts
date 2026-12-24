import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { checkCustomerAbout, type CustomerAbout } from "../../../lib/customerAbout";

// The signed-in customer's sex and birth year (both optional). Only Admin → Sales uses them, by group.

export async function GET() {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  await ensureSchema();
  const row = (await getDb().query<CustomerAbout>(
    `SELECT sex, birth_year AS "birthYear" FROM app_users WHERE id = $1`, [access.session.user.id],
  )).rows[0];
  return NextResponse.json(row ?? { sex: null, birthYear: null });
}

export async function PUT(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const about = checkCustomerAbout(await request.json().catch(() => null), new Date().getFullYear());
  if ("error" in about) return NextResponse.json({ error: about.error }, { status: 400 });
  try {
    await ensureSchema();
    await getDb().query("UPDATE app_users SET sex = $2, birth_year = $3 WHERE id = $1", [access.session.user.id, about.sex, about.birthYear]);
    return NextResponse.json(about);
  } catch {
    return NextResponse.json({ error: "This couldn't be saved. Please try again." }, { status: 500 });
  }
}
