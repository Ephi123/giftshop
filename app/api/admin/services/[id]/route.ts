import { NextResponse } from "next/server";
import { checkAdminFee, customerPrice, isUuid } from "../../../../lib/services";
import { formatPrice } from "../../../../lib/shop";
import { requireRoles } from "../../../../lib/server/access";
import { getDb } from "../../../../lib/server/db";

// Admin → Services: approve a service with Mesbo's amount on top, send it back with a
// reason, change the amount of an approved one, or hide it from customers.

type Body = { hidden?: unknown; approve?: unknown; adminFee?: unknown; notApproved?: unknown; version?: unknown };

const notFound = () => NextResponse.json({ error: "Service not found." }, { status: 404 });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireRoles("admin");
  if (!access.ok) return access.response;
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as Body | null;
  if (!isUuid(id) || !body) return notFound();
  const db = getDb();
  try {
    if (typeof body.hidden === "boolean") {
      const result = await db.query("UPDATE services SET hidden_by_admin = $2 WHERE id = $1 AND removed_at IS NULL", [id, body.hidden]);
      return result.rowCount ? NextResponse.json({ updated: true }) : notFound();
    }
    const fee = body.adminFee === undefined ? null : checkAdminFee(body.adminFee);
    if (body.adminFee !== undefined && fee === null) {
      return NextResponse.json({ error: "Enter what Mesbo adds in birr: 0 or more." }, { status: 400 });
    }
    if (body.approve === true || typeof body.notApproved === "string") {
      // Only the version the admin looked at: the owner may have changed it since.
      const version = typeof body.version === "string" ? new Date(body.version) : null;
      if (!version || Number.isNaN(version.getTime())) return NextResponse.json({ error: "Open the service again." }, { status: 400 });
      const note = typeof body.notApproved === "string" ? body.notApproved.replace(/\s+/g, " ").trim().slice(0, 300) : "";
      if (body.approve !== true && !note) return NextResponse.json({ error: "Tell the owner what to change." }, { status: 400 });
      if (body.approve === true && fee === null) return NextResponse.json({ error: "Enter what Mesbo adds in birr: 0 or more." }, { status: 400 });
      const result = await db.query<{ owner_id: string; name: string; price: number; admin_fee: number }>(
        `UPDATE services SET approved_at = CASE WHEN $3 THEN now() END, review_note = $4, admin_fee = COALESCE($5, admin_fee)
          WHERE id = $1 AND removed_at IS NULL AND date_trunc('milliseconds', updated_at) = $2
          RETURNING owner_id::text, name, price::float8, admin_fee::float8`,
        [id, version, body.approve === true, body.approve === true ? null : note, fee],
      );
      const service = result.rows[0];
      if (!service) {
        const exists = await db.query("SELECT 1 FROM services WHERE id = $1 AND removed_at IS NULL", [id]);
        return exists.rowCount
          ? NextResponse.json({ error: "The owner changed this service just now. Look at it again." }, { status: 409 })
          : notFound();
      }
      const message = body.approve === true
        ? `"${service.name}" is approved: customers can book it now for ${formatPrice(customerPrice(service.price, service.admin_fee))}.`
        : `"${service.name}" isn't approved yet: ${note} Change it and save, and Mesbo looks again.`;
      await db.query(
        "INSERT INTO user_notifications (recipient_user_id, event_type, message) VALUES ($1, 'service_reviewed', $2)",
        [service.owner_id, message],
      );
      return NextResponse.json({ updated: true });
    }
    if (fee !== null) {
      const result = await db.query("UPDATE services SET admin_fee = $2 WHERE id = $1 AND removed_at IS NULL", [id, fee]);
      return result.rowCount ? NextResponse.json({ updated: true }) : notFound();
    }
    return notFound();
  } catch (error) {
    console.error("[mesbo] Service review could not be saved:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The service could not be saved." }, { status: 500 });
  }
}
