import { NextResponse } from "next/server";
import { notifyUser } from "../../../lib/server/notify";
import { isUuid, serviceLimits } from "../../../lib/services";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf, guardCity, serviceOwnerInCities } from "../../../lib/server/adminCities";
import { createServiceOwnerAccount } from "../../../lib/server/accounts";
import { ensureSchema, getDb } from "../../../lib/server/db";

// Admin → Services: the service owners' accounts and what they offer.

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

function checkBusiness(body: Record<string, unknown>): { businessName: string; serviceType: string } | { error: string } {
  const businessName = words(body.businessName);
  const serviceType = words(body.serviceType);
  if (businessName.length < serviceLimits.businessName.min || businessName.length > serviceLimits.businessName.max) return { error: "Enter the business name (2–80 characters)." };
  if (serviceType.length < serviceLimits.serviceType.min || serviceType.length > serviceLimits.serviceType.max) return { error: "Choose or type the kind of service (2–40 characters)." };
  return { businessName, serviceType };
}

const readBody = async (request: Request) => {
  const body: unknown = await request.json().catch(() => null);
  return (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
};

export async function GET() {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  // An admin limited to cities sees owners with a service there.
  const cities = cityLimitOf(access.session);
  try {
    await ensureSchema();
    const result = await getDb().query(
      `SELECT owners.user_id::text AS id, owners.business_name AS "businessName", owners.page_id::text AS "pageId", (owners.page_about <> '' OR owners.page_photo IS NOT NULL OR owners.page_cover IS NOT NULL) AS "pageFilled", owners.service_type AS "serviceType",
              owners.active, users.display_name AS name,
              owners.documents_status AS "documentsStatus", owners.policy_version AS "policyVersion", owners.policy_agreed_at AS "policyAgreedAt", owners.documents_note AS "documentsNote",
              COALESCE((SELECT json_agg(json_build_object('kind', kind, 'contentType', content_type, 'fileName', file_name,
                  'sizeBytes', size_bytes, 'uploadedAt', uploaded_at, 'ai', ai_check, 'aiCheckedAt', ai_checked_at) ORDER BY kind)
                FROM owner_documents WHERE owner_id = owners.user_id), '[]') AS documents, profiles.phone_e164 AS phone, profiles.email,
              COALESCE((SELECT json_agg(json_build_object(
                  'id', services.id, 'name', services.name, 'price', services.price::float8, 'image', services.images[1],
                  'isPackage', services.included_service_ids <> '{}', 'isActive', services.is_active, 'hidden', services.hidden_by_admin,
                  'review', CASE WHEN services.approved_at IS NOT NULL THEN 'approved' WHEN services.review_note IS NOT NULL THEN 'not-approved' ELSE 'waiting' END,
                  'reviewNote', services.review_note
                ) ORDER BY services.created_at DESC) FROM services
                WHERE services.owner_id = owners.user_id AND services.removed_at IS NULL), '[]') AS services,
              (SELECT json_build_object('name', sales.name, 'percent', sales.percent, 'enabled', sales.enabled,
                  'startsOn', to_char(sales.starts_on, 'YYYY-MM-DD'), 'endsOn', to_char(sales.ends_on, 'YYYY-MM-DD'), 'all', sales.service_ids = '{}')
                 FROM service_sales sales WHERE sales.owner_id = owners.user_id) AS sale,
              COALESCE((SELECT json_agg(json_build_object(
                  'id', rated.id, 'service', rated.service_name, 'name', deliveries.recipient_name, 'stars', rated.stars, 'text', rated.review, 'hidden', rated.review_hidden
                ) ORDER BY rated.rated_at DESC) FROM service_bookings rated JOIN order_deliveries deliveries ON deliveries.order_id = rated.order_id
                WHERE rated.owner_id = owners.user_id AND rated.stars IS NOT NULL), '[]') AS reviews,
              bookings.waiting, bookings.done, bookings.earned, bookings.fees
         FROM service_owner_profiles owners
         JOIN app_users users ON users.id = owners.user_id
         LEFT JOIN customer_profiles profiles ON profiles.user_id = owners.user_id
         LEFT JOIN LATERAL (
           SELECT count(*) FILTER (WHERE booked.status = 'booked')::int AS waiting,
                  count(*) FILTER (WHERE booked.status = 'done')::int AS done,
                  COALESCE(sum(COALESCE(booked.owner_price, booked.price)) FILTER (WHERE booked.status = 'done'), 0)::float8 AS earned,
                  COALESCE(sum(booked.admin_fee) FILTER (WHERE booked.status = 'done'), 0)::float8 AS fees
             FROM service_bookings booked JOIN orders ON orders.id = booked.order_id
            WHERE booked.owner_id = owners.user_id AND orders.payment_status IN ('paid', 'unpaid')
         ) bookings ON true
        WHERE users.account_status <> 'deleted' ${cities ? `AND ${serviceOwnerInCities("owners.user_id", "$1")}` : ""}
        ORDER BY owners.created_at DESC`,
      cities ? [cities] : [],
    );
    return NextResponse.json(result.rows, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Service owners could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Service owners could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  const body = await readBody(request);
  const business = checkBusiness(body);
  if ("error" in business) return NextResponse.json({ error: business.error }, { status: 400 });
  if (typeof body.name !== "string" || typeof body.email !== "string" || typeof body.phone !== "string" || typeof body.password !== "string") {
    return NextResponse.json({ error: "Name, email, phone, and a temporary password are required." }, { status: 400 });
  }
  try {
    await ensureSchema();
    const account = await createServiceOwnerAccount(body.name, body.email, body.phone, body.password, business);
    return NextResponse.json({ created: true, account }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/^(Enter |Choose |Use a different)/.test(message)) return NextResponse.json({ error: message }, { status: 400 });
    if (message.startsWith("An account already uses")) return NextResponse.json({ error: message }, { status: 409 });
    console.error("[mesbo] Service owner could not be created:", message);
    return NextResponse.json({ error: "The service owner account could not be created." }, { status: 500 });
  }
}

/** Turns an owner on or off, or changes the business name and kind of service. */
export async function PATCH(request: Request) {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  const body = await readBody(request);
  if (!isUuid(body.id)) return NextResponse.json({ error: "Service owner not found." }, { status: 404 });
  const outside = await guardCity(access.session, "serviceOwner", body.id);
  if (outside) return outside;
  try {
    await ensureSchema();
    let result;
    if (typeof body.active === "boolean") {
      result = await getDb().query("UPDATE service_owner_profiles SET active = $2, off_reason = CASE WHEN $2 THEN NULL ELSE off_reason END WHERE user_id = $1", [body.id, body.active]);
      if (result.rowCount) {
        await notifyUser(body.id, "account_status", body.active
          ? "Mesob turned your service account back on. Your approved services can be booked again."
          : "Mesob turned your service account off. Your services can't be booked until Mesob turns it back on. Contact Mesob to ask why.");
      }
    } else {
      const business = checkBusiness(body);
      if ("error" in business) return NextResponse.json({ error: business.error }, { status: 400 });
      result = await getDb().query(
        "UPDATE service_owner_profiles SET business_name = $2, service_type = $3 WHERE user_id = $1",
        [body.id, business.businessName, business.serviceType],
      );
      if (result.rowCount) await notifyUser(body.id, "owner_updated", `Mesob updated your business: ${business.businessName}, ${business.serviceType}.`);
    }
    if (!result.rowCount) return NextResponse.json({ error: "Service owner not found." }, { status: 404 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    console.error("[mesbo] Service owner could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The service owner could not be saved." }, { status: 500 });
  }
}
