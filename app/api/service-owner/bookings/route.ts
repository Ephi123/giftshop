import { NextResponse } from "next/server";
import type { OwnerBooking } from "../../../lib/services";
import { getDb } from "../../../lib/server/db";
import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";

/** The owner's bookings that count: paid, or placed while online payment is off. */
export async function GET() {
  const access = await requireServiceOwner();
  if (!access.ok) return access.response;
  try {
    const result = await getDb().query(
      `SELECT bookings.id::text, orders.order_number, bookings.service_name, bookings.includes, COALESCE(bookings.owner_price, bookings.price)::float8 AS price,
              bookings.starts_at, bookings.for_self, bookings.status, bookings.completed_at, bookings.stars, bookings.review,
              senders.display_name AS customer_name, deliveries.recipient_name, deliveries.phone,
              orders.status = 'delivered' AS products_arrived,
              EXISTS (SELECT 1 FROM gifts WHERE gifts.order_id = orders.id) AS has_message,
              (SELECT json_agg(json_build_object('name', items.product_name, 'quantity', items.quantity, 'unit', items.sale_unit) ORDER BY items.unit_price DESC)
                 FROM order_items items WHERE items.order_id = orders.id AND NOT items.is_service) AS products
         FROM service_bookings bookings
         JOIN orders ON orders.id = bookings.order_id
         JOIN app_users senders ON senders.id = orders.customer_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
        WHERE bookings.owner_id = $1 AND orders.payment_status IN ('paid', 'unpaid')
        ORDER BY bookings.starts_at DESC LIMIT 300`,
      [access.ownerId],
    );
    const bookings: OwnerBooking[] = result.rows.map((row) => ({
      id: row.id, orderNumber: row.order_number, serviceName: row.service_name, includes: row.includes, price: row.price,
      startsAt: new Date(row.starts_at).toISOString(), forSelf: row.for_self, customerName: row.customer_name,
      recipientName: row.recipient_name, recipientPhone: row.phone, status: row.status,
      completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
      products: row.products || [], productsArrived: row.products_arrived, hasMessage: row.has_message,
      stars: row.stars, review: row.review,
    }));
    return NextResponse.json(bookings, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Bookings could not be loaded:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Your bookings could not be loaded." }, { status: 500 });
  }
}
