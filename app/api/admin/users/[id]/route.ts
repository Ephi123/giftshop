import { NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/access";
import { isFullAdmin } from "../../../../lib/adminAccess";
import { resetAccountPasswordByAdmin } from "../../../../lib/server/accounts";
import { getDb } from "../../../../lib/server/db";
import { notifyUser } from "../../../../lib/server/notify";
import { deleteFile, storedKeyOf } from "../../../../lib/server/storage";

type UserAction = "reset-password" | "suspend" | "restore" | "delete";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireAdmin("users");
  if (!access.ok) return access.response;

  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Choose a valid user account." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body !== "object" || body === null ||
    !("action" in body) || typeof body.action !== "string" ||
    !["reset-password", "suspend", "restore", "delete"].includes(body.action)
  ) {
    return NextResponse.json({ error: "Choose a valid account action." }, { status: 400 });
  }
  const action = body.action as UserAction;

  // Only a full admin resets, suspends, restores or deletes another admin's account.
  if (!isFullAdmin(access.session.user)) {
    const target = await getDb().query("SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin'", [id]);
    if (target.rowCount) return NextResponse.json({ error: "Only a full admin can change another admin's account." }, { status: 403 });
  }

  if (action === "reset-password") {
    try {
      const temporaryPassword = await resetAccountPasswordByAdmin(id);
      await notifyUser(id, "password_reset", "Mesob reset your password. Sign in with the temporary password Mesob gave you, then choose your own.").catch(() => undefined);
      return NextResponse.json({ updated: true, temporaryPassword });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.startsWith("This account") || message.startsWith("The account")) {
        return NextResponse.json({ error: message }, { status: 409 });
      }
      return NextResponse.json({ error: "The account password could not be reset." }, { status: 500 });
    }
  }

  const client = await getDb().connect();
  let removedPicture: string | null = null;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(827341, 1)");
    const target = await client.query<{
      id: string;
      name: string;
      status: string;
      isAdmin: boolean;
    }>(
      `SELECT users.id::text AS id, users.display_name AS name,
              users.account_status AS status,
              EXISTS (SELECT 1 FROM user_roles WHERE user_id = users.id AND role = 'admin') AS "isAdmin"
         FROM app_users users
        WHERE users.id = $1
        FOR UPDATE`,
      [id],
    );
    if (!target.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "User account not found." }, { status: 404 });
    }
    const user = target.rows[0];
    if (user.status === "deleted") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This account has already been deleted." }, { status: 409 });
    }
    if (action === "restore" && user.status !== "suspended") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Only suspended accounts can be restored." }, { status: 409 });
    }
    if (action === "suspend" && user.status !== "active") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Only active accounts can be suspended." }, { status: 409 });
    }
    if (action === "delete" && user.status !== "active" && user.status !== "suspended") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This account cannot be deleted." }, { status: 409 });
    }
    if (user.isAdmin && !isFullAdmin(access.session.user)) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Only a full admin can change another admin's account." }, { status: 403 });
    }
    if (action !== "restore" && id === access.session.user.id) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "You cannot suspend or delete your own administrator account." }, { status: 409 });
    }

    if (user.isAdmin && user.status === "active" && action !== "restore") {
      const remainingAdmins = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total
           FROM user_roles
           JOIN app_users ON app_users.id = user_roles.user_id
          WHERE user_roles.role = 'admin'
            AND app_users.account_status = 'active'
            AND NOT EXISTS (SELECT 1 FROM admin_permissions WHERE admin_permissions.user_id = app_users.id)
            AND app_users.id <> $1`,
        [id],
      );
      if (Number(remainingAdmins.rows[0]?.total || 0) === 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "The last full administrator cannot be suspended or deleted." }, { status: 409 });
      }
    }

    if (action === "suspend") {
      await client.query(
        "UPDATE app_users SET account_status = 'suspended', updated_at = now() WHERE id = $1",
        [id],
      );
      await notifyUser(id, "account_status", "Mesob suspended your account. Contact Mesob to ask why.", client);
    } else if (action === "restore") {
      await client.query(
        "UPDATE app_users SET account_status = 'active', updated_at = now() WHERE id = $1",
        [id],
      );
      await notifyUser(id, "account_status", "Mesob turned your account back on. Welcome back.", client);
    } else {
      await client.query(
        `DELETE FROM email_login_attempts
          WHERE email IN (
            SELECT lower(email) FROM customer_profiles WHERE user_id = $1 AND email IS NOT NULL
            UNION
            SELECT phone_e164 FROM customer_profiles WHERE user_id = $1 AND phone_e164 IS NOT NULL
          )`,
        [id],
      );
      await client.query("DELETE FROM carts WHERE user_id = $1", [id]);
      await client.query("DELETE FROM user_notifications WHERE recipient_user_id = $1", [id]);
      await client.query(
        `DELETE FROM phone_verifications
          WHERE user_id = $1
             OR phone_e164 = (
               SELECT phone_e164 FROM customer_profiles WHERE user_id = $1
             )`,
        [id],
      );
      await client.query("DELETE FROM gift_unlock_attempts WHERE user_id = $1", [id]);
      await client.query("UPDATE gifts SET recipient_user_id = NULL WHERE recipient_user_id = $1", [id]);
      await client.query("DELETE FROM auth_identities WHERE user_id = $1", [id]);
      await client.query("DELETE FROM user_roles WHERE user_id = $1", [id]);
      await client.query("DELETE FROM delivery_profiles WHERE user_id = $1", [id]);
      await client.query(
        `UPDATE customer_profiles
            SET email = NULL, phone_e164 = NULL, phone_verified_at = NULL
          WHERE user_id = $1`,
        [id],
      );
      const picture = await client.query<{ profile_image: string | null }>("SELECT profile_image FROM app_users WHERE id = $1", [id]);
      removedPicture = picture.rows[0]?.profile_image ?? null;
      await client.query(
        `UPDATE app_users
            SET display_name = 'Deleted account', profile_image = NULL,
                must_change_password = true, account_status = 'deleted', updated_at = now()
          WHERE id = $1`,
        [id],
      );
    }
    await client.query("COMMIT");
    // A deleted account's picture leaves cloud storage too.
    const pictureKey = removedPicture ? storedKeyOf(removedPicture) : null;
    if (pictureKey) await deleteFile("public", pictureKey).catch(() => undefined);
    return NextResponse.json({
      updated: true,
      user: {
        id,
        name: action === "delete" ? "Deleted account" : user.name,
        status: action === "suspend" ? "suspended" : action === "restore" ? "active" : "deleted",
        roles: action === "delete" ? [] : undefined,
        email: action === "delete" ? null : undefined,
        phone: action === "delete" ? null : undefined,
        deliveryActive: action === "delete" ? false : undefined,
      },
    });
  } catch {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "The account could not be updated." }, { status: 500 });
  } finally {
    client.release();
  }
}
