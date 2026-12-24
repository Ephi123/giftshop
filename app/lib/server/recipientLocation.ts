import { NextResponse } from "next/server";
import { auth } from "../../../auth";
import { normalizePhone } from "./accounts";
import { ensureSchema, getDb } from "./db";
import { checkOrderPlace, findCity } from "../deliveryCities";
import { shippingKm } from "../shipping";
import { loadDeliveryCities } from "./deliveryCities";
import { hasGiftAccess } from "./giftAccess";
import { firstError, hasErrors, validateDelivery } from "../validation";
import { requoteShipping } from "./extraShipping";
import { sendNotificationEmails } from "./notificationEmails";
import { sendNotificationTelegrams } from "./notificationTelegram";

// The recipient of a gift confirms (or corrects) where the parcel should go, from the link in
// their "a gift is coming" SMS or Telegram (remembered in a cookie, see giftAccess.ts). Someone
// signed in with the verified phone number the order is addressed to may also see or change it.
// The link belongs to the gift message when there is one, otherwise to the order itself.

export const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const addressFields = ["addressLine1", "addressLine2", "city", "region"] as const;

export type DeliveryRow = {
  order_id: string;
  order_number: string;
  status: string;
  customer_id: string;
  delivery_person_id: string | null;
  recipient_name: string;
  phone: string;
  address_line_1: string;
  address_line_2: string | null;
  city: string;
  region: string;
  postal_code: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  location_confirmed_at: Date | null;
  sender?: string;
};

export type FoundDelivery = { delivery: DeliveryRow } | { response: NextResponse };

/** The verified phone of whoever is signed in, when they have no link cookie; or a 403 answer. */
async function recipientPhoneOrRefusal(codeHolder: boolean): Promise<{ phone: string | null } | { response: NextResponse }> {
  if (codeHolder) return { phone: null };
  let phone = "";
  const session = await auth();
  try {
    if (session?.user?.id && session.user.phoneVerified && session.user.phone) phone = normalizePhone(session.user.phone);
  } catch { /* handled below */ }
  if (!phone) return { response: NextResponse.json({ error: "Open the link in your SMS to confirm the delivery location." }, { status: 403 }) };
  return { phone };
}

const deliveryColumns = `orders.id::text AS order_id, orders.order_number, orders.status,
            orders.customer_id::text, orders.delivery_person_id::text,
            deliveries.recipient_name, deliveries.phone, deliveries.address_line_1, deliveries.address_line_2,
            deliveries.city, deliveries.region, deliveries.postal_code, deliveries.country,
            deliveries.latitude, deliveries.longitude, deliveries.location_confirmed_at,
            (SELECT display_name FROM app_users WHERE app_users.id = orders.customer_id) AS sender`;

/** The delivery of a gift message (its id), for the recipient. */
export async function findGiftRecipient(request: Request, giftId: string): Promise<FoundDelivery> {
  const access = await recipientPhoneOrRefusal(hasGiftAccess(request, "location", giftId) || hasGiftAccess(request, "open", giftId));
  if ("response" in access) return access;
  await ensureSchema();
  const result = await getDb().query<DeliveryRow>(
    `SELECT ${deliveryColumns}
       FROM gifts
       JOIN orders ON orders.id = gifts.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
      WHERE gifts.id = $1 AND ($2::text IS NULL OR deliveries.phone = $2) AND orders.payment_status IN ('paid', 'unpaid')
        -- A booked service's parcel goes to the service; its address can't be changed.
        AND NOT EXISTS (SELECT 1 FROM service_bookings WHERE service_bookings.order_id = orders.id)`,
    [giftId, access.phone],
  );
  const delivery = result.rows[0];
  if (!delivery) {
    return { response: NextResponse.json({ error: "This gift is not available for this recipient account." }, { status: 404 }) };
  }
  return { delivery };
}

/** The delivery of an order sent as a gift without a gift message (the order id), for the recipient. */
export async function findOrderRecipient(request: Request, orderId: string): Promise<FoundDelivery> {
  const access = await recipientPhoneOrRefusal(hasGiftAccess(request, "location", orderId));
  if ("response" in access) return access;
  await ensureSchema();
  const result = await getDb().query<DeliveryRow>(
    `SELECT ${deliveryColumns}
       FROM orders
       JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
      WHERE orders.id = $1 AND NOT orders.for_self AND orders.recipient_code IS NOT NULL
        AND ($2::text IS NULL OR deliveries.phone = $2) AND orders.payment_status IN ('paid', 'unpaid')
        AND NOT EXISTS (SELECT 1 FROM service_bookings WHERE service_bookings.order_id = orders.id)`,
    [orderId, access.phone],
  );
  const delivery = result.rows[0];
  if (!delivery) return { response: NextResponse.json({ error: "This gift is not available for this recipient account." }, { status: 404 }) };
  return { delivery };
}

function present(delivery: DeliveryRow) {
  return {
    recipientName: delivery.recipient_name,
    addressLine1: delivery.address_line_1,
    addressLine2: delivery.address_line_2 || "",
    city: delivery.city,
    region: delivery.region,
    latitude: delivery.latitude,
    longitude: delivery.longitude,
    confirmedAt: delivery.location_confirmed_at ? new Date(delivery.location_confirmed_at).toISOString() : null,
    // Once the parcel is in their hands there is nothing left to change.
    editable: delivery.status !== "delivered",
    sender: (delivery.sender || "").trim().split(/\s+/)[0] || "",
    orderNumber: delivery.order_number,
  };
}

/** GET: the delivery location the recipient sees. */
export async function locationGet(find: () => Promise<FoundDelivery>) {
  try {
    const found = await find();
    if ("response" in found) return found.response;
    return NextResponse.json(present(found.delivery), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Delivery location load failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The delivery location could not be loaded." }, { status: 500 });
  }
}

const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

/** PUT: the recipient confirms or changes the delivery location. */
export async function locationPut(request: Request, find: () => Promise<FoundDelivery>) {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  try {
    const found = await find();
    if ("response" in found) return found.response;
    const { delivery } = found;
    if (delivery.status === "delivered") {
      return NextResponse.json({ error: "This gift has already been delivered." }, { status: 409 });
    }

    const address = Object.fromEntries(addressFields.map((key) => [key, typeof body[key] === "string" ? String(body[key]).trim() : ""])) as
      Record<(typeof addressFields)[number], string>;
    // The name and phone can't change here: the phone is how the recipient is recognised.
    const errors = validateDelivery({
      recipientName: delivery.recipient_name,
      phone: delivery.phone,
      postalCode: delivery.postal_code,
      country: delivery.country,
      ...address,
    });
    if (hasErrors(errors)) return NextResponse.json({ error: firstError(errors) }, { status: 400 });

    let latitude: number | null = null;
    let longitude: number | null = null;
    if (body.latitude != null || body.longitude != null) {
      if (!isCoordinate(body.latitude, 90) || !isCoordinate(body.longitude, 180)) {
        return NextResponse.json({ error: "The map pin isn't valid. Move it or remove it and try again." }, { status: 400 });
      }
      latitude = Math.round(body.latitude * 1e6) / 1e6;
      longitude = Math.round(body.longitude * 1e6) / 1e6;
    }

    const changed =
      address.addressLine1 !== delivery.address_line_1 ||
      address.addressLine2 !== (delivery.address_line_2 || "") ||
      address.city !== delivery.city ||
      address.region !== delivery.region ||
      latitude !== delivery.latitude ||
      longitude !== delivery.longitude;

    if (changed) {
      const cities = await loadDeliveryCities();
      const pin = latitude !== null && longitude !== null ? { latitude, longitude } : null;
      // Sent from abroad to a town outside the delivery cities (or from before a city was turned off).
      const outside = !findCity(cities, delivery.city);
      if (findCity(cities, address.city) || address.city !== delivery.city) {
        const place = checkOrderPlace(cities, address.city, pin, outside);
        if ("error" in place) return NextResponse.json({ error: place.error }, { status: 400 });
        if (place.city) address.city = place.city.name;
      }
      // Its fee was worked out by the kilometre from that spot, so the pin moves only a little.
      if (outside && !findCity(cities, address.city) && pin && delivery.latitude !== null && delivery.longitude !== null
        && shippingKm({ latitude: delivery.latitude, longitude: delivery.longitude }, pin) > 15) {
        return NextResponse.json({ error: "The delivery fee was paid for the spot the sender chose. Move the pin only within 15 km of it, or ask the sender to contact Mesob's support." }, { status: 400 });
      }
    }

    const client = await getDb().connect();
    try {
      await client.query("BEGIN");
      const updated = await client.query<Pick<DeliveryRow, "address_line_1" | "address_line_2" | "city" | "region" | "latitude" | "longitude" | "location_confirmed_at">>(
        `UPDATE order_deliveries
            SET address_line_1 = $2, address_line_2 = $3, city = $4, region = $5,
                latitude = $6, longitude = $7, location_confirmed_at = now()
          WHERE order_id = $1
          RETURNING address_line_1, address_line_2, city, region, latitude, longitude, location_confirmed_at`,
        [delivery.order_id, address.addressLine1, address.addressLine2 || null, address.city, address.region, latitude, longitude],
      );
      // A farther spot may cost more shipping: the sender is asked to pay it before it ships, in one
      // message that also says who moved it (then the plain notice below isn't sent to them or admin).
      const firstName = delivery.recipient_name.trim().split(/\s+/)[0] || "The recipient";
      const told = changed ? (await requoteShipping(client, delivery.order_id, firstName)).told : false;
      // Tell the sender, the shop and the assigned driver. A failed notice must not undo the change.
      await client.query("SAVEPOINT location_notice");
      try {
        const message = changed
          ? `${delivery.recipient_name} changed the delivery location for order ${delivery.order_number}.`
          : `${delivery.recipient_name} confirmed the delivery location for order ${delivery.order_number}.`;
        if (!told) {
          await client.query(
            `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
             VALUES ($1, $2, 'delivery_location_confirmed', $3)`,
            [delivery.customer_id, delivery.order_id, message],
          );
          await client.query(
            `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
             VALUES ('admin', $1, 'delivery_location_confirmed', $2)`,
            [delivery.order_id, message],
          );
        }
        if (delivery.delivery_person_id) {
          await client.query(
            `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message)
             VALUES ($1, $2, 'delivery_location_confirmed', $3)`,
            [delivery.delivery_person_id, delivery.order_id, message],
          );
        }
        await client.query("RELEASE SAVEPOINT location_notice");
      } catch (noticeError) {
        await client.query("ROLLBACK TO SAVEPOINT location_notice");
        console.error("[mesbo] Location notification skipped:", noticeError instanceof Error ? noticeError.message : noticeError);
      }
      await client.query("COMMIT");
      if (changed) {
        void sendNotificationEmails().catch(() => undefined);
        void sendNotificationTelegrams().catch(() => undefined);
      }
      return NextResponse.json({ ...present({ ...delivery, ...updated.rows[0] }), changed });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("[mesbo] Delivery location save failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The delivery location couldn't be saved. Please try again." }, { status: 500 });
  }
}
