import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { auth } from "../../../auth";
import { canAdmin, isFullAdmin, type AdminArea } from "../adminAccess";

export type AccountRole = "customer" | "admin" | "delivery" | "service_owner" | "shop_owner";

export type AccessResult =
  | { ok: true; session: Session }
  | { ok: false; response: NextResponse };

export async function requireAuthenticatedSession(): Promise<AccessResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sign in to continue." }, { status: 401 }),
    };
  }
  if (session.user.accountStatus !== "active") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "This account is suspended or no longer active." },
        { status: 403 },
      ),
    };
  }
  return { ok: true, session };
}

export async function requireRoles(...roles: AccountRole[]): Promise<AccessResult> {
  const result = await requireAuthenticatedSession();
  if (!result.ok) return result;
  if (result.session.user.mustChangePassword) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Change your temporary password before accessing this feature." },
        { status: 403 },
      ),
    };
  }
  if (!roles.some((role) => result.session.user.roles.includes(role))) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Your account does not have permission to access this feature." },
        { status: 403 },
      ),
    };
  }
  return result;
}

const notAllowed = () => NextResponse.json({ error: "Your admin access doesn't include this part of Admin." }, { status: 403 });

/** An admin who may use this part of Admin. */
export async function requireAdmin(area: AdminArea): Promise<AccessResult> {
  const result = await requireRoles("admin");
  if (!result.ok) return result;
  return canAdmin(result.session.user, area) ? result : { ok: false, response: notAllowed() };
}

/** A full admin: only they give or change admin access. */
export async function requireFullAdmin(): Promise<AccessResult> {
  const result = await requireRoles("admin");
  if (!result.ok) return result;
  return isFullAdmin(result.session.user)
    ? result
    : { ok: false, response: NextResponse.json({ error: "Only a super admin can do this." }, { status: 403 }) };
}
