import type { Pool, PoolClient } from "pg";
import { formatGiftCode } from "../giftCode";
import { publicSiteUrl } from "../giftLink";
import { salePrice } from "../holidaySale";
import { bookingTime, type OwnerService, type Service, type ServiceForReview, type ServiceInput, type ServiceRating, type ServiceSale } from "../services";
import { bagServiceCharge, defaultShopFees, type ShopFees } from "../shopOwners";
import { getDb } from "./db";
import { newGiftCode } from "./giftCode";
import { sendSms } from "./sms";
import { isPublicFileUrl, storePhotos } from "./storage";

type Db = Pool | PoolClient;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "";

type ServiceRow = {
  id: string; name: string; description: string; price: number; images: string[];
  address_line_1: string; city: string; region: string; latitude: number; longitude: number;
  open_days: number[]; open_from: string; open_to: string; duration_minutes: number | null;
  includes: { id: string; name: string }[] | null; product_ids: string[]; business_name: string; service_type: string;
  is_active: boolean; hidden_by_admin: boolean; approved: boolean; review_note: string | null; updated_at: Date;
  sale: { name: string; nameAm: string; percent: number; endsOn: string } | null;
  rating: { average: number; count: number } | null;
};

/** A service a customer can book now, with who to tell about it and how the price is shared. */
export type BookableService = Service & { ownerId: string; ownerPhone: string; ownerShare: number; adminFee: number };

function priceFor(row: ServiceRow): { price: number; regularPrice?: number } {
  // Customers see the owner's price (after their sale); Mesob's charge is added at checkout.
  const usual = Number(row.price);
  if (!row.sale) return { price: usual };
  return { price: salePrice(usual, row.sale.percent), regularPrice: usual };
}

const toService = (row: ServiceRow): Service => ({
  id: row.id, name: row.name, description: row.description,
  // Customers pay the owner's price and Mesob's amount. The owner's sale is on their part only.
  ...priceFor(row),
  ...(row.sale ? { sale: { name: row.sale.name, nameAm: row.sale.nameAm, endsOn: row.sale.endsOn } } : {}),
  ...(row.rating ? { rating: row.rating } : {}),
  images: row.images,
  addressLine1: row.address_line_1, city: row.city, region: row.region, latitude: row.latitude, longitude: row.longitude,
  openDays: row.open_days, openFrom: row.open_from, openTo: row.open_to, durationMinutes: row.duration_minutes,
  includes: row.includes || [], productIds: row.product_ids || [], businessName: row.business_name, serviceType: row.service_type,
});

// Photos are kept in the database, so lists carry only the main one.
const columns = (images: string) => `services.id::text, services.name, services.description, services.price::float8 AS price, ${images} AS images,
  services.address_line_1, services.city, services.region, services.latitude, services.longitude,
  services.open_days, services.open_from, services.open_to, services.duration_minutes, services.is_active, services.hidden_by_admin,
  services.product_ids::text[] AS product_ids,
  services.approved_at IS NOT NULL AS approved, services.review_note, services.updated_at,
  (SELECT json_agg(json_build_object('id', parts.id, 'name', parts.name) ORDER BY array_position(services.included_service_ids, parts.id))
     FROM services parts WHERE parts.id = ANY(services.included_service_ids)) AS includes,
  (SELECT json_build_object('name', sales.name, 'nameAm', sales.name_am, 'percent', sales.percent, 'endsOn', to_char(sales.ends_on, 'YYYY-MM-DD'))
     FROM service_sales sales
    WHERE sales.owner_id = services.owner_id AND sales.enabled
      AND (now() AT TIME ZONE 'Africa/Addis_Ababa')::date BETWEEN sales.starts_on AND sales.ends_on
      AND (sales.service_ids = '{}' OR services.id = ANY(sales.service_ids))) AS sale,
  (SELECT json_build_object('average', round(avg(rated.stars), 1), 'count', count(*)) FROM service_bookings rated
    WHERE rated.service_id = services.id AND rated.stars IS NOT NULL AND NOT rated.review_hidden HAVING count(*) > 0) AS rating,
  owners.business_name, owners.service_type`;

const bookable = `services.removed_at IS NULL AND services.is_active AND NOT services.hidden_by_admin AND services.approved_at IS NOT NULL
  AND owners.active AND owners.documents_status = 'approved' AND users.account_status = 'active'
  AND EXISTS (SELECT 1 FROM user_roles WHERE user_roles.user_id = owners.user_id AND user_roles.role::text = 'service_owner')`;

const tables = `services
  JOIN service_owner_profiles owners ON owners.user_id = services.owner_id
  JOIN app_users users ON users.id = services.owner_id`;

/** What customers can book, newest first, with the main photo unless it isn't needed. */
export async function listServices({ photos = true } = {}): Promise<Service[]> {
  const result = await getDb().query<ServiceRow>(
    `SELECT ${columns(photos ? "services.images[1:1]" : "'{}'::text[]")} FROM ${tables} WHERE ${bookable} ORDER BY services.created_at DESC`,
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
  if (!row) return null;
  const service = toService(row);
  // The owner gets the price customers see; Mesob's charge on it comes from the service bands.
  return { ...service, ownerId: row.owner_id, ownerPhone: row.phone || "", ownerShare: service.price, adminFee: bagServiceCharge(service.price, await loadServiceFees(db)) };
}

/** All of an owner's services, with every photo (they edit them). */
export async function listOwnerServices(ownerId: string, db: Db = getDb()): Promise<OwnerService[]> {
  const result = await db.query<ServiceRow>(
    `SELECT ${columns("services.images")} FROM ${tables}
      WHERE services.owner_id = $1 AND services.removed_at IS NULL ORDER BY services.created_at DESC`,
    [ownerId],
  );
  // They edit the usual price, so the sale isn't taken off here.
  return result.rows.map((row) => ({
    ...toService({ ...row, sale: null }), price: Number(row.price), salePercent: row.sale?.percent ?? null,
    isActive: row.is_active, hiddenByAdmin: row.hidden_by_admin,
    review: row.approved ? "approved" : row.review_note ? "not-approved" : "waiting", reviewNote: row.review_note,
  }));
}

/**
 * Mesob's charge on a booked service, by band of the service's price (the same kind of bands
 * as products): a fixed amount below the low limit, a percent up to the high limit, a fixed
 * amount above. Added at checkout as part of Mesob's service charge.
 */
export async function loadServiceFees(db: Db = getDb()): Promise<ShopFees> {
  const result = await db.query<ShopFees>(
    `SELECT low_limit::float8 AS "lowLimit", low_fee::float8 AS "lowFee", service_percent::float8 AS "servicePercent",
            high_limit::float8 AS "highLimit", high_fee::float8 AS "highFee"
       FROM service_settings WHERE low_limit IS NOT NULL`,
  );
  return result.rows[0] || defaultShopFees;
}

/** Changes the service bands; bookings from now on are charged by them (bookings made keep theirs). */
export async function saveServiceFees(fees: ShopFees, db: Db = getDb()) {
  await db.query(
    `INSERT INTO service_settings (id, low_limit, low_fee, service_percent, high_limit, high_fee, updated_at)
     VALUES (true, $1, $2, $3, $4, $5, now())
     ON CONFLICT (id) DO UPDATE SET low_limit = $1, low_fee = $2, service_percent = $3, high_limit = $4, high_fee = $5, updated_at = now()`,
    [fees.lowLimit, fees.lowFee, fees.servicePercent, fees.highLimit, fees.highFee],
  );
}

/** Services waiting for the admin's approval, oldest first. */
export async function listServicesForReview(): Promise<ServiceForReview[]> {
  const result = await getDb().query<ServiceRow & { owner_name: string; owner_phone: string | null; was_approved: boolean; product_names: string[] | null; papers_ok: boolean }>(
    `SELECT ${columns("services.images")}, users.display_name AS owner_name, owners.documents_status = 'approved' AS papers_ok,
            (SELECT phone_e164 FROM customer_profiles WHERE user_id = services.owner_id) AS owner_phone,
            services.was_approved,
            (SELECT array_agg(products.name ORDER BY array_position(services.product_ids, products.id))
               FROM products WHERE products.id = ANY(services.product_ids)) AS product_names
       FROM ${tables}
      WHERE services.removed_at IS NULL AND services.approved_at IS NULL AND services.review_note IS NULL AND owners.active
      ORDER BY services.updated_at`,
  );
  return result.rows.map((row) => {
    const { regularPrice: _regular, sale: _sale, rating: _rating, ...service } = toService({ ...row, sale: null, rating: null });
    return {
      ...service, price: Number(row.price), ownerName: row.owner_name, ownerPhone: row.owner_phone || "",
      updatedAt: row.updated_at.toISOString(), changed: row.was_approved, productNames: row.product_names || [], papersOk: row.papers_ok,
    };
  });
}

/** The latest ratings of a service. */
export async function listReviews(serviceId: string): Promise<ServiceRating[]> {
  const result = await getDb().query<{ recipient_name: string; stars: number; review: string | null; rated_at: Date }>(
    `SELECT deliveries.recipient_name, bookings.stars, bookings.review, bookings.rated_at
       FROM service_bookings bookings JOIN order_deliveries deliveries ON deliveries.order_id = bookings.order_id
      WHERE bookings.service_id = $1 AND bookings.stars IS NOT NULL AND NOT bookings.review_hidden
      ORDER BY bookings.rated_at DESC LIMIT 30`,
    [serviceId],
  );
  return result.rows.map((row) => ({
    name: firstName(row.recipient_name), stars: row.stars, text: row.review || "", ratedAt: row.rated_at.toISOString(),
  }));
}

/** The owner's sale as they saved it, running or not; null before the first one. */
export async function loadServiceSale(ownerId: string): Promise<ServiceSale | null> {
  const result = await getDb().query<ServiceSale>(
    `SELECT name, name_am AS "nameAm", percent, to_char(starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(ends_on, 'YYYY-MM-DD') AS "endsOn",
            enabled, service_ids::text[] AS "serviceIds" FROM service_sales WHERE owner_id = $1`,
    [ownerId],
  );
  return result.rows[0] ?? null;
}

/** Saves the owner's sale. Says what is wrong, or "". */
export async function saveServiceSale(ownerId: string, sale: ServiceSale): Promise<string> {
  if (sale.serviceIds.length) {
    const own = await getDb().query("SELECT 1 FROM services WHERE owner_id = $1 AND removed_at IS NULL AND id = ANY($2::uuid[])", [ownerId, sale.serviceIds]);
    if (own.rowCount !== sale.serviceIds.length) return "Choose the services on sale again.";
  }
  await getDb().query(
    `INSERT INTO service_sales (owner_id, name, name_am, percent, starts_on, ends_on, enabled, service_ids)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid[])
     ON CONFLICT (owner_id) DO UPDATE SET name = $2, name_am = $3, percent = $4, starts_on = $5, ends_on = $6, enabled = $7,
       service_ids = $8::uuid[], updated_at = now()`,
    [ownerId, sale.name, sale.nameAm, sale.percent, sale.startsOn, sale.endsOn, sale.enabled, sale.serviceIds],
  );
  return "";
}

export async function removeServiceSale(ownerId: string): Promise<void> {
  await getDb().query("DELETE FROM service_sales WHERE owner_id = $1", [ownerId]);
}

/** Adds a service, or changes the owner's own one. Says what is wrong, or "". */
export async function saveService(ownerId: string, input: ServiceInput, id?: string): Promise<string> {
  const db = getDb();
  // Photos sent back are ours already; new ones go to cloud storage (when it is set up).
  if (input.images.some((image) => !image.startsWith("data:") && !isPublicFileUrl(image))) return "Add your photos again.";
  const service = { ...input, images: await storePhotos(input.images, "services") };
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
  if (service.productIds.length) {
    const products = await db.query("SELECT 1 FROM products WHERE is_active AND id = ANY($1::uuid[])", [service.productIds]);
    if (products.rowCount !== service.productIds.length) return "One of the gifts you chose is no longer in the shop. Choose them again.";
  }
  let submitted = false;
  const values = [
    ownerId, service.name, service.description, service.price, service.images, service.includedServiceIds,
    service.addressLine1, service.city, service.region, service.latitude, service.longitude,
    service.openDays, service.openFrom, service.openTo, service.durationMinutes, service.isActive, service.productIds,
  ];
  if (!id) {
    await db.query(
      `INSERT INTO services (owner_id, name, description, price, images, included_service_ids, address_line_1, city, region,
                             latitude, longitude, open_days, open_from, open_to, duration_minutes, is_active, product_ids)
       VALUES ($1, $2, $3, $4, $5, $6::uuid[], $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::uuid[])`,
      values,
    );
    await askForReview(ownerId, service.name, false);
    return "";
  }
  // Showing or hiding it is the owner's choice; any other change is checked again first.
  const updated = await db.query<{ submitted: boolean }>(
    `UPDATE services SET name = $2, description = $3, price = $4, images = $5, included_service_ids = $6::uuid[],
            address_line_1 = $7, city = $8, region = $9, latitude = $10, longitude = $11, open_days = $12,
            open_from = $13, open_to = $14, duration_minutes = $15, is_active = $16, product_ids = $17::uuid[], updated_at = now(),
            approved_at = CASE WHEN same.unchanged THEN services.approved_at END,
            review_note = CASE WHEN same.unchanged THEN services.review_note END
       FROM (SELECT (name, description, price, images, included_service_ids, address_line_1, city, region, latitude, longitude,
                     open_days, open_from, open_to, duration_minutes, product_ids)
                    IS NOT DISTINCT FROM ($2, $3, $4::numeric, $5::text[], $6::uuid[], $7, $8, $9, $10::float8, $11::float8, $12::integer[], $13, $14, $15::integer, $17::uuid[]) AS unchanged
               FROM services WHERE id = $18) same
      WHERE owner_id = $1 AND id = $18 AND removed_at IS NULL
      RETURNING NOT same.unchanged AS submitted`,
    [...values, id],
  );
  if (!updated.rowCount) return "This service no longer exists.";
  submitted = updated.rows[0].submitted;
  if (submitted) await askForReview(ownerId, service.name, true);
  return "";
}

/** Tells the admins that a service waits for their approval. */
async function askForReview(ownerId: string, name: string, changed: boolean) {
  await getDb().query(
    `INSERT INTO user_notifications (recipient_role, event_type, message)
     SELECT 'admin', 'service_submitted', business_name || $2 FROM service_owner_profiles WHERE user_id = $1`,
    [ownerId, ` ${changed ? "changed" : "added"} "${name}". Approve it in Admin → Services.`],
  );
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
                                   includes, price, starts_at, for_self, service_code, text_recipient, owner_price, admin_fee)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [orderId, service.id, service.ownerId, service.name, service.businessName, service.ownerPhone, service.serviceType,
      service.includes.map((part) => part.name), service.price, booking.startsAt, booking.forSelf, code, booking.textRecipient,
      service.ownerShare, service.adminFee],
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
    const texts: Promise<unknown>[] = [];
    if (booking.business_phone) {
      texts.push(sendSms(
        booking.business_phone,
        `Mesob: new booking! ${booking.service_name} for ${booking.recipient_name} on ${when}. See it at ${site}/service-owner`,
      ));
    }
    if (booking.text_recipient) {
      const what = `${booking.includes.length ? "the package " : ""}"${booking.service_name}"`;
      const opening = booking.for_self
        ? `you booked ${what}`
        : `good news! ${firstName(booking.sender) || "Someone"} got you ${what}`;
      texts.push(sendSms(
        booking.phone,
        `Mesob: Hi ${firstName(booking.recipient_name) || "there"}, ${opening} at ${booking.business_name}, ${booking.address}, on ${when}. ` +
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

/** Once the service is done: asks the person who had it to rate it, with their private link. */
export async function textAboutRating(bookingId: string, origin: string): Promise<void> {
  try {
    const result = await getDb().query<{ service_name: string; business_name: string; service_code: string; rating_token: string; recipient_name: string; phone: string }>(
      `SELECT bookings.service_name, bookings.business_name, bookings.service_code, bookings.rating_token, deliveries.recipient_name, deliveries.phone
         FROM service_bookings bookings JOIN order_deliveries deliveries ON deliveries.order_id = bookings.order_id
        WHERE bookings.id = $1 AND bookings.rating_token IS NOT NULL`,
      [bookingId],
    );
    const booking = result.rows[0];
    if (!booking) return;
    await sendSms(
      booking.phone,
      `Mesob: Hi ${firstName(booking.recipient_name) || "there"}, how was ${booking.service_name} at ${booking.business_name}? ` +
      `Give it stars: ${publicSiteUrl(origin)}${ratingPath(booking.service_code, booking.rating_token)}`,
    );
  } catch (error) {
    console.error("[mesbo] Rating SMS failed:", error instanceof Error ? error.message : error);
  }
}

export const ratingPath = (code: string, token: string) => `/s/${code}?rate=${token}`;

/**
 * An order's status for opening its gift message. With a service, the flower carrying
 * the QR card is handed over at the service, so it counts as delivered once that is done.
 */
export const giftOrderStatusSql = `CASE WHEN EXISTS (SELECT 1 FROM service_bookings WHERE service_bookings.order_id = orders.id AND service_bookings.status <> 'done')
  THEN 'shipped' ELSE orders.status::text END`;
