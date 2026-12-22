import { NextResponse } from "next/server";
import { requireAdmin, type AccountRole } from "../../../lib/server/access";
import { validatePersonName } from "../../../lib/validation";
import { ensureSchema, getDb } from "../../../lib/server/db";
import { adminAreas, checkAdminAreas, isFullAdmin } from "../../../lib/adminAccess";
import { notifyUser } from "../../../lib/server/notify";

const roles: AccountRole[] = ["customer", "admin", "delivery", "service_owner", "shop_owner"];
const pageSizeLimit = 25;

export async function GET(request: Request) {
  const access = await requireAdmin("users");
  if (!access.ok) return access.response;

  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") || "1");
  const pageSize = Number(params.get("pageSize") || "10");
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) ||
      pageSize < 1 || pageSize > pageSizeLimit) {
    return NextResponse.json({ error: "Choose a valid user-list page." }, { status: 400 });
  }

  // Optional search (name, email or phone) and role filter.
  const query = (params.get("q") || "").trim().slice(0, 80);
  const role = params.get("role") || "";
  if (role && !roles.includes(role as AccountRole)) {
    return NextResponse.json({ error: "Choose a valid role." }, { status: 400 });
  }
  const like = `%${query.toLowerCase().replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
  // Phones are stored as +2519…: "0911 234" or "911-234" should still match.
  const digits = query.replace(/\D/g, "").replace(/^0/, "");
  const filter = `
    WHERE ($3 = '' OR lower(users.display_name) LIKE $4 OR lower(COALESCE(profiles.email, '')) LIKE $4
           OR ($5 <> '' AND (COALESCE(profiles.phone_e164, '') LIKE '%' || $5 || '%'
                             OR COALESCE(delivery.phone_e164, '') LIKE '%' || $5 || '%')))
      AND ($6 = '' OR EXISTS (SELECT 1 FROM user_roles WHERE user_roles.user_id = users.id AND user_roles.role::text = $6))`;
  const searchParams = [query, like, digits.length >= 3 ? digits : "", role];

  try {
    await ensureSchema();
    const [count, users] = await Promise.all([
      getDb().query<{ total: string }>(
        `SELECT count(*)::text AS total
           FROM app_users users
           LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
           LEFT JOIN delivery_profiles delivery ON delivery.user_id = users.id
         ${filter.replace(/\$(\d)/g, (_, n) => `$${Number(n) - 2}`)}`,
        searchParams,
      ),
      getDb().query(
        `SELECT users.id::text AS id, users.display_name AS name,
                profiles.email, profiles.phone_e164 AS phone,
                profiles.phone_verified_at IS NOT NULL AS "phoneVerified",
                users.must_change_password AS "mustChangePassword",
                users.account_status AS status,
                delivery.active AS "deliveryActive",
                users.created_at AS "createdAt",
                COALESCE((
                  SELECT array_agg(user_roles.role::text ORDER BY user_roles.role::text)
                    FROM user_roles WHERE user_roles.user_id = users.id
                ), ARRAY[]::text[]) AS roles,
                (SELECT areas FROM admin_permissions WHERE admin_permissions.user_id = users.id) AS "adminAreas",
                COALESCE((SELECT city_ids::text[] FROM admin_permissions WHERE admin_permissions.user_id = users.id), ARRAY[]::text[]) AS "adminCities"
           FROM app_users users
           LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
           LEFT JOIN delivery_profiles delivery ON delivery.user_id = users.id
         ${filter}
          ORDER BY users.created_at DESC, users.id
          LIMIT $1 OFFSET $2`,
        [pageSize, (page - 1) * pageSize, ...searchParams],
      ),
    ]);

    return NextResponse.json({
      users: users.rows,
      total: Number(count.rows[0]?.total || 0),
      page,
      pageSize,
    });
  } catch {
    return NextResponse.json({ error: "User accounts could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireAdmin("users");
  if (!access.ok) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body !== "object" || body === null ||
    !("userId" in body) || typeof body.userId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.userId) ||
    !("name" in body) || typeof body.name !== "string" ||
    !("roles" in body) || !Array.isArray(body.roles) ||
    body.roles.some((role) => typeof role !== "string" || !roles.includes(role as AccountRole))
  ) {
    return NextResponse.json({ error: "Enter a valid user name and access roles." }, { status: 400 });
  }

  const name = body.name.trim();
  const requestedRoles = [...new Set(body.roles as AccountRole[])];
  // null: a full admin; a list: only those parts of Admin; left out: keep what they have.
  const askedAreas = "adminAreas" in body ? checkAdminAreas(body.adminAreas) : undefined;
  if ("adminAreas" in body && askedAreas === undefined) {
    return NextResponse.json({ error: "Choose full admin, or at least one part of Admin." }, { status: 400 });
  }
  // The delivery cities a limited admin works in; an empty list means every city.
  const askedCities = "adminCities" in body ? body.adminCities : undefined;
  if (askedCities !== undefined && (!Array.isArray(askedCities) || askedCities.length > 50 || askedCities.some((id) => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)))) {
    return NextResponse.json({ error: "Choose the admin's cities again." }, { status: 400 });
  }
  const fullAdmin = isFullAdmin(access.session.user);
  if (validatePersonName(name) || requestedRoles.length === 0) {
    return NextResponse.json({ error: "A user needs a name and at least one access role." }, { status: 400 });
  }

  await ensureSchema();
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(827341, 1)");

    const target = await client.query<{ id: string; isAdmin: boolean; limited: boolean; status: string }>(
      `SELECT users.id::text AS id,
              users.account_status AS status,
              EXISTS (SELECT 1 FROM user_roles WHERE user_id = users.id AND role = 'admin') AS "isAdmin",
              EXISTS (SELECT 1 FROM admin_permissions WHERE user_id = users.id) AS limited
         FROM app_users users
        WHERE users.id = $1
        FOR UPDATE`,
      [body.userId],
    );
    if (!target.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "User account not found." }, { status: 404 });
    }
    if (target.rows[0].status === "deleted") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Deleted accounts cannot be edited." }, { status: 409 });
    }

    const hasAdminRole = requestedRoles.includes("admin");
    // Only a full admin gives admin access, changes it, or edits another admin.
    if (!fullAdmin && (target.rows[0].isAdmin || hasAdminRole || askedAreas !== undefined || askedCities !== undefined)) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Only a full admin can give or change admin access." }, { status: 403 });
    }
    if (target.rows[0].id === access.session.user.id && !hasAdminRole) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "You cannot remove your own administrator access." }, { status: 409 });
    }
    if (target.rows[0].id === access.session.user.id && Array.isArray(askedAreas)) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "You cannot limit your own admin access. Ask another full admin." }, { status: 409 });
    }
    // A new admin with no choice made starts as a full admin; one who stays keeps what they had.
    const nextAreas = !hasAdminRole ? null : askedAreas !== undefined ? askedAreas : null;
    const staysFull = hasAdminRole && (askedAreas === undefined ? !target.rows[0].limited : askedAreas === null);
    if (target.rows[0].isAdmin && !target.rows[0].limited && !staysFull) {
      const adminCount = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total
           FROM user_roles
           JOIN app_users ON app_users.id = user_roles.user_id
          WHERE user_roles.role = 'admin' AND app_users.account_status = 'active'
            AND NOT EXISTS (SELECT 1 FROM admin_permissions WHERE admin_permissions.user_id = app_users.id)`,
      );
      if (Number(adminCount.rows[0]?.total || 0) <= 1) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "The last full administrator cannot be removed or limited." }, { status: 409 });
      }
    }

    // Service owners need a business name and service type, so they start in Admin → Services.
    if (requestedRoles.includes("service_owner")) {
      const owner = await client.query("SELECT 1 FROM service_owner_profiles WHERE user_id = $1", [body.userId]);
      if (!owner.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Create service owners in Admin → Services." }, { status: 400 });
      }
    }
    // Shop owners need a business and a kind of product, so they start in Admin → Shop owners.
    if (requestedRoles.includes("shop_owner")) {
      const owner = await client.query("SELECT 1 FROM shop_owner_profiles WHERE user_id = $1", [body.userId]);
      if (!owner.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Create shop owners in Admin → Shop owners." }, { status: 400 });
      }
    }

    if (requestedRoles.includes("delivery")) {
      const profile = await client.query<{ phone: string | null; phoneVerifiedAt: Date | null }>(
        `SELECT phone_e164 AS phone, phone_verified_at AS "phoneVerifiedAt"
           FROM customer_profiles WHERE user_id = $1 FOR UPDATE`,
        [body.userId],
      );
      if (!profile.rows[0]?.phone || !profile.rows[0].phoneVerifiedAt) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: "This user must have a verified phone number before delivery access can be granted." },
          { status: 400 },
        );
      }
      await client.query(
        `INSERT INTO delivery_profiles (user_id, phone_e164, phone_verified_at, active)
         VALUES ($1, $2, $3, true)
         ON CONFLICT (user_id) DO UPDATE
           SET phone_e164 = EXCLUDED.phone_e164,
               phone_verified_at = EXCLUDED.phone_verified_at,
               active = true`,
        [body.userId, profile.rows[0].phone, profile.rows[0].phoneVerifiedAt],
      );
    } else {
      await client.query("UPDATE delivery_profiles SET active = false WHERE user_id = $1", [body.userId]);
    }

    // What they could do before, to tell them what changed.
    const accessOf = async () => {
      const result = await client.query<{ roles: string[]; areas: string[] | null; cities: string[] }>(
        `SELECT ARRAY(SELECT role::text FROM user_roles WHERE user_id = $1 ORDER BY role) AS roles,
                (SELECT areas FROM admin_permissions WHERE user_id = $1) AS areas,
                COALESCE((SELECT array_agg(cities.name ORDER BY cities.name) FROM admin_permissions
                            JOIN delivery_cities cities ON cities.id = ANY(admin_permissions.city_ids)
                           WHERE admin_permissions.user_id = $1), ARRAY[]::text[]) AS cities`, [body.userId],
      );
      return result.rows[0];
    };
    const before = await accessOf();
    await client.query("UPDATE app_users SET display_name = $2, updated_at = now() WHERE id = $1", [body.userId, name]);
    await client.query("DELETE FROM user_roles WHERE user_id = $1", [body.userId]);
    await client.query(
      `INSERT INTO user_roles (user_id, role)
       SELECT $1, role::account_role FROM unnest($2::text[]) AS role`,
      [body.userId, requestedRoles],
    );
    if (!hasAdminRole || (askedAreas !== undefined && nextAreas === null) || (askedAreas === undefined && !target.rows[0].isAdmin)) {
      await client.query("DELETE FROM admin_permissions WHERE user_id = $1", [body.userId]);
    } else if (Array.isArray(nextAreas)) {
      // Cities only ever narrow a limited admin; those no longer in the list are dropped.
      const cities = askedCities === undefined ? null : (await client.query<{ id: string }>(
        "SELECT id::text FROM delivery_cities WHERE id = ANY($1::uuid[]) ORDER BY created_at, name", [[...new Set(askedCities as string[])]],
      )).rows.map((row) => row.id);
      if (cities && cities.length < new Set(askedCities as string[]).size) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "One of those delivery cities no longer exists. Choose again." }, { status: 400 });
      }
      await client.query(
        `INSERT INTO admin_permissions (user_id, areas, city_ids, updated_by) VALUES ($1, $2, COALESCE($4::uuid[], '{}'), $3)
         ON CONFLICT (user_id) DO UPDATE SET areas = EXCLUDED.areas, city_ids = COALESCE($4::uuid[], admin_permissions.city_ids),
           updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [body.userId, nextAreas, access.session.user.id, cities],
      );
    }
    const after = await accessOf();
    const wasAdmin = before.roles.includes("admin"), isAdmin = after.roles.includes("admin");
    const areaNames = (areas: string[]) => adminAreas.filter((area) => areas.includes(area.id)).map((area) => area.label).join(", ");
    const where = after.cities.length ? ` Only for ${after.cities.join(", ")}.` : "";
    if (wasAdmin !== isAdmin || JSON.stringify(before.areas) !== JSON.stringify(after.areas) || JSON.stringify(before.cities) !== JSON.stringify(after.cities)) {
      await notifyUser(body.userId, "admin_access", !isAdmin
        ? "Your Mesob admin access was removed."
        : after.areas === null
          ? `Mesob gave you full admin access. Open Admin from your menu.`
          : `${wasAdmin ? "Your Mesob admin access changed" : "Mesob gave you admin access"}: ${areaNames(after.areas)}.${where} Open Admin from your menu.`, client);
    }
    if (before.roles.includes("delivery") !== after.roles.includes("delivery")) {
      await notifyUser(body.userId, "delivery_access", after.roles.includes("delivery")
        ? "You can now deliver Mesob orders. Open the delivery portal from your menu."
        : "Your Mesob delivery access was removed.", client);
    }
    await client.query("COMMIT");

    return NextResponse.json({
      updated: true,
      user: {
        id: body.userId,
        name,
        roles: requestedRoles,
        deliveryActive: requestedRoles.includes("delivery"),
      },
    });
  } catch {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "The user account could not be updated." }, { status: 500 });
  } finally {
    client.release();
  }
}
