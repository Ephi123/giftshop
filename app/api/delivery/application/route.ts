import { NextResponse } from "next/server";
import { auth } from "../../../../auth";
import { getDb } from "../../../lib/server/db";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in to view your delivery application." }, { status: 401 });
  }
  try {
    const result = await getDb().query<{ active: boolean }>(
      "SELECT active FROM delivery_profiles WHERE user_id = $1",
      [session.user.id],
    );
    return NextResponse.json({ applied: Boolean(result.rows[0]), active: result.rows[0]?.active || false });
  } catch {
    return NextResponse.json({ error: "Your delivery application could not be loaded." }, { status: 500 });
  }
}

export async function POST() {
  const session = await auth();
  if (
    !session?.user?.id ||
    !session.user.phoneVerified ||
    !session.user.roles.includes("customer")
  ) {
    return NextResponse.json(
      { error: "Sign in with a verified customer account before applying." },
      { status: 401 },
    );
  }

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const customer = await client.query<{ phone_e164: string | null; phone_verified_at: Date | null }>(
      `SELECT phone_e164, phone_verified_at FROM customer_profiles
        WHERE user_id = $1 FOR UPDATE`,
      [session.user.id],
    );
    const profile = customer.rows[0];
    if (!profile?.phone_e164 || !profile.phone_verified_at) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Verify your phone before applying." }, { status: 400 });
    }
    const existing = await client.query<{ active: boolean }>(
      "SELECT active FROM delivery_profiles WHERE user_id = $1 FOR UPDATE",
      [session.user.id],
    );
    if (existing.rows[0]) {
      await client.query("ROLLBACK");
      return NextResponse.json({
        applied: true,
        active: existing.rows[0].active,
        message: existing.rows[0].active ? "Your delivery account is active." : "Your application is awaiting admin approval.",
      });
    }
    await client.query(
      `INSERT INTO delivery_profiles (user_id, phone_e164, phone_verified_at)
       VALUES ($1, $2, $3)`,
      [session.user.id, profile.phone_e164, profile.phone_verified_at],
    );
    await client.query(
      "INSERT INTO user_roles (user_id, role) VALUES ($1, 'delivery') ON CONFLICT DO NOTHING",
      [session.user.id],
    );
    await client.query("COMMIT");
    return NextResponse.json({ applied: true, active: false }, { status: 201 });
  } catch {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "Your delivery application could not be submitted." }, { status: 500 });
  } finally {
    client.release();
  }
}
