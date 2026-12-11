import type { Pool, PoolClient } from "pg";
import { formatGiftCode } from "../giftCode";
import { publicSiteUrl } from "../giftLink";
import { bookingTime, type OwnerService, type Service, type ServiceInput } from "../services";
import { getDb } from "./db";
import { newGiftCode } from "./giftCode";
import { sendSms } from "./sms";

type Db = Pool | PoolClient;

type ServiceRow = {
  id: string; name: string; description: string; price: number; images: string[];
  address_line_1: string; city: string; region: string; latitude: number; longitude: number;
  open_days: number[]; open_from: string; open_to: string; duration_minutes: number | null;
  includes: { id: string; name: string }[] | null; business_name: string; service_type: string;
  is_active: boolean; hidden_by_admin: boolean;
};

/** A service a customer can book now, with who to tell about it. */
export type BookableService = Service & { ownerId: string; ownerPhone: string };

const toService = (row: ServiceRow): Service => ({
  id: row.id, name: row.name, description: row.description, price: Number(row.price), images: row.images,
  addressLine1: row.address_line_1, city: row.city, region: row.region, latitude: row.latitude, longitude: row.longitude,
  openDays: row.open_days, openFrom: row.open_from, openTo: row.open_to, durationMinutes: row.duration_minutes,
  includes: row.includes || [], businessName: row.business_name, serviceType: row.service_type,
});

// Photos are kept in the database, so lists carry only the main one.
const columns = (images: string) => `services.id::text, services.name, services.description, services.price::float8 AS price, ${images} AS images,
  services.address_line_1, services.city, services.region, services.latitude, services.longitude,
  services.open_days, services.open_from, services.open_to, services.duration_minutes, services.is_active, services.hidden_by_admin,
  (SELECT json_agg(json_build_object('id', parts.id, 'name', parts.name) ORDER BY array_position(services.included_service_ids, parts.id))
     FROM services parts WHERE parts.id = ANY(services.included_service_ids)) AS includes,
  owners.business_name, owners.service_type`;

const bookable = `services.removed_at IS NULL AND services.is_active AND NOT services.hidden_by_admin
  AND owners.active AND users.account_status = 'active'
  AND EXISTS (SELECT 1 FROM user_roles WHERE user_roles.user_id = owners.user_id AND user_roles.role::text = 'service_owner')`;

const tables = `services
  JOIN service_owner_profiles owners ON owners.user_id = services.owner_id
  JOIN app_users users ON users.id = services.owner_id`;

/** What customers can book, newest first. */
export async function listServices(db: Db = getDb()): Promise<Service[]> {
  const result = await db.query<ServiceRow>(
    `SELECT ${columns("services.images[1:1]")} FROM ${tables} WHERE ${bookable} ORDER BY services.created_at DESC`,
  );
  return result.rows.map(toService);
}

export async function loadBookableService(id: string, db: Db = getDb()): Promise<BookableService | null> {
  const result = await db.query<ServiceRow & { owner_id: string; phone: string | null }>(
    `SELECT ${columns("services.images")}, services.owner_id::text,
            (SELECT phone_e164 FROM customer_profiles WHERE user_id = services.owner_id) AS phone
       FROM ${tables} WHERE services.id = $1 AND ${bookable}`,
    [id],
  );
  const row = result.rows[0];
  return row ? { ...toService(row), ownerId: row.owner_id, ownerPhone: row.phone || "" } : null;
}

/** All of an owner's services, with every photo (they edit them). */
export async function listOwnerServices(ownerId: string, db: Db = getDb()): Promise<OwnerService[]> {
  const result = await db.query<ServiceRow>(
    `SELECT ${columns("services.images")} FROM ${tables}
      WHERE services.owner_id = $1 AND services.removed_at IS NULL ORDER BY services.created_at DESC`,
    [ownerId],
  );
  return result.rows.map((row) => ({ ...toService(row), isActive: row.is_active, hiddenByAdmin: row.hidden_by_admin }));
}

/** Adds a service, or changes the owner's own one. Says what is wrong, or "". */
export async function saveService(ownerId: string, service: ServiceInput, id?: string): Promise<string> {
  const db = getDb();
  if (service.includedServiceIds.length) {
    // A package holds the owner's single services, never itself or another package.
    const parts = await db.query(
      `SELECT 1 FROM services WHERE owner_id = $1 AND removed_at IS NULL AND id = ANY($2::uuid[])
          AND id IS DISTINCT FROM $3::uuid AND included_service_ids = '{}'`,
      [ownerId, service.includedServiceIds, id ?? null],
    );
    if (parts.rowCount !== service.includedServiceIds.length) return "Choose the services in this package again.";
    if (id && await packageHolding(ownerId, id)) return "This service is already part of a package, so it can't become a package.";
  }
  const values = [
    ownerId, service.name, service.description, service.price, service.images, service.includedServiceIds,
    service.addressLine1, service.city, service.region, service.latitude, service.longitude,
    service.openDays, service.openFrom, service.openTo, service.durationMinutes, service.isActive,
  ];
  if (!id) {
    await db.query(
      `INSERT INTO services (owner_id, name, description, price, images, included_service_ids, address_line_1, city, region,
                             latitude, longitude, open_days, open_from, open_to, duration_minutes, is_active)
       VALUES ($1, $2, $3, $4, $5, $6::uuid[], $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      values,
    );
    return "";
  }
  const updated = await db.query(
    `UPDATE services SET name = $2, description = $3, price = $4, images = $5, included_service_ids = $6::uuid[],
            address_line_1 = $7, city = $8, region = $9, latitude = $10, longitude = $11, open_days = $12,
            open_from = $13, open_to = $14, duration_minutes = $15, is_active = $16, updated_at = now()
      WHERE owner_id = $1 AND id = $17 AND removed_at IS NULL`,
    [...values, id],
  );
  return updated.rowCount ? "" : "This service no longer exists.";
}

async function packageHolding(ownerId: string, id: string): Promise<string | undefined> {
  const found = await getDb().query<{ name: string }>(
    "SELECT name FROM services WHERE owner_id = $1 AND removed_at IS NULL AND $2::uuid = ANY(included_service_ids) LIMIT 1",
    [ownerId, id],
  );
  return found.rows[0]?.name;
}

/** Takes a service out of the shop. Its bookings keep their own copy. */
export async function removeService(ownerId: string, id: string): Promise<string> {
  const holder = await packageHolding(ownerId, id);
  if (holder) return `It is part of your package "${holder}". Change or delete that package first.`;
  const removed = await getDb().query(
    "UPDATE services SET removed_at = now(), is_active = false WHERE owner_id = $1 AND id = $2 AND removed_at IS NULL",
    [ownerId, id],
  );
  return removed.rowCount ? "" : "This service no longer exists.";
}

/** Saves the booking that belongs to a new order (inside its transaction). */
export async function addBooking(
  client: PoolClient,
  orderId: string,
  service: BookableService,
  booking: { startsAt: Date; forSelf: boolean; textRecipient: boolean },
) {
  let code = "";
  for (let attempt = 0; attempt < 5 && !code; attempt += 1) {
    const candidate = newGiftCode();
    const taken = await client.query("SELECT 1 FROM service_bookings WHERE service_code = $1", [candidate]);
    if (!taken.rowCount) code = candidate;
  }
  if (!code) throw new Error("Could not create a service code.");
  await client.query(
    `INSERT INTO service_bookings (order_id, service_id, owner_id, service_name, business_name, business_phone, service_type,
                                   includes, price, starts_at, for_self, service_code, text_recipient)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [orderId, service.id, service.ownerId, service.name, service.businessName, service.ownerPhone, service.serviceType,
      service.includes.map((part) => part.name), service.price, booking.startsAt, booking.forSelf, code, booking.textRecipient],
  );
}

/** Tells the owner about a booking once its order counts (placed without online payment, or paid). */
export async function addBookingNotification(client: PoolClient, orderId: string) {
  const result = await client.query<{ owner_id: string | null; service_name: string; starts_at: Date; recipient_name: string }>(
    `SELECT bookings.owner_id::text, bookings.service_name, bookings.starts_at, deliveries.recipient_name
       FROM service_bookings bookings JOIN order_deliveries deliveries ON deliveries.order_id = bookings.order_id
      WHERE bookings.order_id = $1`,
    [orderId],
  );
  const booking = result.rows[0];
  if (!booking?.owner_id) return;
  await client.query(
    `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, 'service_booked', $3)`,
    [booking.owner_id, orderId, `New booking: ${booking.service_name} for ${booking.recipient_name} on ${bookingTime(booking.starts_at)}.`],
  );
}

/**
 * After the order is saved: texts the owner, and the recipient with their service
 * code. Sent once. An SMS problem never undoes the order; the customer sees the code too.
 */
export async function textAboutBooking(orderId: string, origin: string): Promise<void> {
  try {
    const result = await getDb().query<{
      service_name: string; business_name: string; business_phone: string; service_code: string; starts_at: Date;
      for_self: boolean; text_recipient: boolean; includes: string[]; sender: string; recipient_name: string; phone: string; address: string;
    }>(
      `UPDATE service_bookings bookings SET announced_at = now()
         FROM orders, app_users senders, order_deliveries deliveries
        WHERE bookings.order_id = $1 AND bookings.announced_at IS NULL AND orders.id = bookings.order_id
          AND orders.payment_status IN ('paid', 'unpaid')
          AND senders.id = orders.customer_id AND deliveries.order_id = orders.id
        RETURNING bookings.service_name, bookings.business_name, bookings.business_phone, bookings.service_code, bookings.starts_at,
                  bookings.for_self, bookings.text_recipient, bookings.includes, senders.display_name AS sender,
                  deliveries.recipient_name, deliveries.phone, deliveries.address_line_1 || ', ' || deliveries.city AS address`,
      [orderId],
    );
    const booking = result.rows[0];
    if (!booking) return;
    const when = bookingTime(booking.starts_at);
    const site = publicSiteUrl(origin);
    const firstName = (name: string) => name.trim().split(/\s+/)[0] || "";
    const texts: Promise<unknown>[] = [];
    if (booking.business_phone) {
      texts.push(sendSms(
        booking.business_phone,
        `Mesbo: new booking! ${booking.service_name} for ${booking.recipient_name} on ${when}. See it at ${site}/service-owner`,
      ));
    }
    if (booking.text_recipient) {
      const what = `${booking.includes.length ? "the package " : ""}"${booking.service_name}"`;
      const opening = booking.for_self
        ? `you booked ${what}`
        : `good news! ${firstName(booking.sender) || "Someone"} got you ${what}`;
      texts.push(sendSms(
        booking.phone,
        `Mesbo: Hi ${firstName(booking.recipient_name) || "there"}, ${opening} at ${booking.business_name}, ${booking.address}, on ${when}. ` +
        `Your service code: ${formatGiftCode(booking.service_code)}. Show it when you get there. Details: ${site}/s/${booking.service_code}`,
      ).then(() => getDb().query("UPDATE service_bookings SET recipient_texted_at = now() WHERE order_id = $1", [orderId])));
    }
    for (const sent of await Promise.allSettled(texts)) {
      if (sent.status === "rejected") console.error("[mesbo] Booking SMS failed:", sent.reason instanceof Error ? sent.reason.message : sent.reason);
    }
  } catch (error) {
    console.error("[mesbo] Booking messages failed:", error instanceof Error ? error.message : error);
  }
}

/**
 * An order's status for opening its gift message. With a service, the flower carrying
 * the QR card is handed over at the service, so it counts as delivered once that is done.
 */
export const giftOrderStatusSql = `CASE WHEN EXISTS (SELECT 1 FROM service_bookings WHERE service_bookings.order_id = orders.id AND service_bookings.status <> 'done')
  THEN 'shipped' ELSE orders.status::text END`;
