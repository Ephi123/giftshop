import { NextResponse } from "next/server";
import { notifyUser } from "../../../../lib/server/notify";
import { isUuid } from "../../../../lib/services";
import { formatPrice } from "../../../../lib/shop";
import { requireAdmin } from "../../../../lib/server/access";
import { guardCity } from "../../../../lib/server/adminCities";
import { getDb } from "../../../../lib/server/db";

// Admin → Services: approve a service, send it back with a reason, or hide it from customers.
// Mesob's charge on a booking is added at checkout: see /api/admin/service-fee.

type Body = { hidden?: unknown; approve?: unknown; notApproved?: unknown; version?: unknown };

const notFound = () => NextResponse.json({ error: "Service not found." }, { status: 404 });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAdmin("services");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const outside = await guardCity(access.session, "service", id);
  if (outside) return outside;
  const body = await request.json().catch(() => null) as Body | null;
  if (!isUuid(id) || !body) return notFound();
  const db = getDb();
  try {
    if (typeof body.hidden === "boolean") {
      const result = await db.query<{ owner_id: string; name: string }>(
        "UPDATE services SET hidden_by_admin = $2 WHERE id = $1 AND removed_at IS NULL RETURNING owner_id::text, name", [id, body.hidden],
      );
      const row = result.rows[0];
      if (!row) return notFound();
      await notifyUser(row.owner_id, "service_hidden", body.hidden
        ? `Mesob took ${row.name} off the services page. Contact Mesob to ask why.`
        : `Mesob put ${row.name} back on the services page.`);
      return NextResponse.json({ updated: true });
    }
    if (body.approve !== true && typeof body.notApproved !== "string") return notFound();
    const approve = body.approve === true;
    // Only the version the admin looked at: the owner may have changed it since.
    const version = typeof body.version === "string" ? new Date(body.version) : null;
    if (!version || Number.isNaN(version.getTime())) return NextResponse.json({ error: "Open the service again." }, { status: 400 });
    const note = typeof body.notApproved === "string" ? body.notApproved.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!approve && !note) return NextResponse.json({ error: "Tell the owner what to change." }, { status: 400 });
    const result = await db.query<{ owner_id: string; name: string; price: number }>(
      `UPDATE services SET approved_at = CASE WHEN $3 THEN now() END, review_note = $4, was_approved = was_approved OR $3
        WHERE id = $1 AND removed_at IS NULL AND date_trunc('milliseconds', updated_at) = $2
        RETURNING owner_id::text, name, price::float8`,
      [id, version, approve, approve ? null : note],
    );
    const service = result.rows[0];
    if (!service) {
      const exists = await db.query("SELECT 1 FROM services WHERE id = $1 AND removed_at IS NULL", [id]);
      return exists.rowCount
        ? NextResponse.json({ error: "The owner changed this service just now. Look at it again." }, { status: 409 })
        : notFound();
    }
    const message = approve
      ? `"${service.name}" is approved: customers can book it now for ${formatPrice(service.price)}, plus Mesob's charge at checkout.`
      : `"${service.name}" isn't approved yet: ${note} Change it and save, and Mesob looks again.`;
    await db.query(
      "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'service_reviewed', $2)",
      [service.owner_id, message],
    );
    return NextResponse.json({ updated: true });
  } catch (error) {
    console.error("[mesbo] Service review could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The service could not be saved." }, { status: 500 });
  }
}
