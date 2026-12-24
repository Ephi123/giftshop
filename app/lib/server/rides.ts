import type { Pool, PoolClient } from "pg";
import { formatGiftCode } from "../giftCode";
import { publicSiteUrl } from "../giftLink";
import { pickupTime, rideClassNames, rideFare, type OrderRide, type RideClass, type RideClassSetting, type RideOffer, type RideStatus } from "../rides";
import { bookingTime } from "../services";
import { getDb } from "./db";
import { sendSms } from "./sms";
import { distanceMeters } from "./tracking";

// Rides to a booked service: the classes and fares, the ride saved with an order, the recipient's
// pickup spot, the driver's steps, and the booking-day reminder.

type Db = Pool | PoolClient;

export async function loadRideClasses(db: Db = getDb()): Promise<RideClassSetting[]> {
  const result = await db.query<RideClassSetting>(
    `SELECT class, fare::float8 AS fare, max_km::float8 AS "maxKm", enabled FROM ride_classes
      ORDER BY array_position(ARRAY['economy', 'comfort', 'luxury'], class)`,
  );
  return result.rows;
}

/** What customers can choose now. */
export async function loadRideOffers(db: Db = getDb()): Promise<RideOffer[]> {
  return (await loadRideClasses(db)).filter((item) => item.enabled && item.fare > 0).map(({ enabled: _enabled, ...offer }) => offer);
}

export async function saveRideClasses(settings: RideClassSetting[], db: Db = getDb()) {
  for (const item of settings) {
    await db.query(
      `INSERT INTO ride_classes (class, fare, max_km, enabled, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (class) DO UPDATE SET fare = EXCLUDED.fare, max_km = EXCLUDED.max_km, enabled = EXCLUDED.enabled, updated_at = now()`,
      [item.class, item.fare, item.maxKm, item.enabled],
    );
  }
}

/** Saves the ride that comes with a new order (inside its transaction). fare: what the order charges for it. */
export async function addRide(client: PoolClient, orderId: string, offer: RideOffer, roundTrip: boolean) {
  await client.query(
    "INSERT INTO service_rides (order_id, class, round_trip, fare, max_km) VALUES ($1, $2, $3, $4, $5)",
    [orderId, offer.class, roundTrip, rideFare(offer.fare, roundTrip), offer.maxKm],
  );
}

type RideRow = {
  id: string; order_id: string; class: RideClass; round_trip: boolean; fare: number; status: RideStatus; max_km: number;
  pickup_latitude: number | null; pickup_longitude: number | null; pickup_address: string | null; pickup_km: number | null;
  pickup_at: Date | null; pickup_confirmed_at: Date | null;
  driver_id: string | null; driver_name: string | null; driver_phone: string | null; driver_car: string | null;
};

/** extra: more columns, each followed by a comma. */
const rideSelectWith = (extra = "") => `
  SELECT ${extra} rides.id::text, rides.order_id::text, rides.class, rides.round_trip, rides.fare::float8 AS fare, rides.status, rides.max_km::float8 AS max_km,
         rides.pickup_latitude, rides.pickup_longitude, rides.pickup_address, rides.pickup_km::float8 AS pickup_km,
         rides.pickup_at, rides.pickup_confirmed_at, rides.driver_id::text,
         drivers.display_name AS driver_name, driver_contacts.phone_e164 AS driver_phone,
         NULLIF(concat_ws(' · ', initcap(driver_profiles.vehicle_class), driver_profiles.vehicle_note), '') AS driver_car
    FROM service_rides rides
    LEFT JOIN app_users drivers ON drivers.id = rides.driver_id
    LEFT JOIN customer_profiles driver_contacts ON driver_contacts.user_id = rides.driver_id
    LEFT JOIN delivery_profiles driver_profiles ON driver_profiles.user_id = rides.driver_id`;
const rideSelect = rideSelectWith();

function toRide(row: RideRow, showPhone: boolean): OrderRide {
  return {
    id: row.id, class: row.class, roundTrip: row.round_trip, fare: Number(row.fare), status: row.status,
    ...(row.pickup_confirmed_at && row.pickup_latitude !== null && row.pickup_longitude !== null && row.pickup_at ? {
      pickup: {
        latitude: row.pickup_latitude, longitude: row.pickup_longitude, address: row.pickup_address || "",
        km: Number(row.pickup_km ?? 0), at: row.pickup_at.toISOString(), confirmedAt: row.pickup_confirmed_at.toISOString(),
      },
    } : {}),
    ...(row.driver_id && row.driver_name ? {
      driver: { id: row.driver_id, name: row.driver_name, phone: showPhone ? row.driver_phone : null, car: row.driver_car },
    } : {}),
  };
}

/** The rides of some orders, by order id. showPhone: include the driver's phone (admin, buyer, recipient). */
export async function loadOrderRides(orderIds: string[], db: Db = getDb(), showPhone = true): Promise<Map<string, OrderRide>> {
  if (!orderIds.length) return new Map();
  const result = await db.query<RideRow>(`${rideSelect} WHERE rides.order_id = ANY($1::uuid[])`, [orderIds]);
  return new Map(result.rows.map((row) => [row.order_id, toRide(row, showPhone)]));
}

/** The ride for a booking, found by its service code (the recipient's page), with where and when the service is. */
export async function rideForBooking(code: string, db: Db = getDb()) {
  const result = await db.query<RideRow & { starts_at: Date; service_latitude: number; service_longitude: number; business_name: string; city: string }>(
    `${rideSelectWith("bookings.starts_at, deliveries.latitude AS service_latitude, deliveries.longitude AS service_longitude, bookings.business_name, deliveries.city,")}
       JOIN service_bookings bookings ON bookings.order_id = rides.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = rides.order_id
       JOIN orders ON orders.id = rides.order_id
      WHERE bookings.service_code = $1 AND orders.payment_status IN ('paid', 'unpaid')`,
    [code],
  );
  return result.rows[0] ? { ride: toRide(result.rows[0], true), row: result.rows[0] } : null;
}

/**
 * The recipient pins where to be picked up. It must be within the class's distance of the service,
 * before the pickup has started and before the booking. Says what's wrong, or "".
 */
export async function confirmPickup(code: string, spot: { latitude: number; longitude: number; address: string }): Promise<string | { pickupAt: string; km: number }> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const found = await client.query<{ id: string; status: RideStatus; max_km: number; starts_at: Date; latitude: number; longitude: number; order_id: string; confirmed: boolean }>(
      `SELECT rides.id::text, rides.status, rides.max_km::float8 AS max_km, bookings.starts_at,
              deliveries.latitude, deliveries.longitude, rides.order_id::text, rides.pickup_confirmed_at IS NOT NULL AS confirmed
         FROM service_rides rides
         JOIN service_bookings bookings ON bookings.order_id = rides.order_id
         JOIN order_deliveries deliveries ON deliveries.order_id = rides.order_id
         JOIN orders ON orders.id = rides.order_id
        WHERE bookings.service_code = $1 AND orders.payment_status IN ('paid', 'unpaid')
        FOR UPDATE OF rides`,
      [code],
    );
    const ride = found.rows[0];
    if (!ride) {
      await client.query("ROLLBACK");
      return "This booking has no ride.";
    }
    if (ride.status !== "waiting") {
      await client.query("ROLLBACK");
      return "The ride has already started, so the pickup spot can't change. Call your driver.";
    }
    if (ride.starts_at.getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      return "The booking time has passed.";
    }
    const km = Math.round(distanceMeters(spot, { latitude: ride.latitude, longitude: ride.longitude }) / 100) / 10;
    if (km > ride.max_km) {
      await client.query("ROLLBACK");
      return `That spot is ${km} km from the service. The ride picks up within ${ride.max_km} km: choose a closer spot.`;
    }
    const at = pickupTime(ride.starts_at, km);
    await client.query(
      `UPDATE service_rides SET pickup_latitude = $2, pickup_longitude = $3, pickup_address = $4, pickup_km = $5, pickup_at = $6,
              pickup_confirmed_at = now() WHERE id = $1`,
      [ride.id, spot.latitude, spot.longitude, spot.address, km, at],
    );
    await client.query(
      `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
       SELECT 'admin', $1, 'order_status_updated', $2`,
      [ride.order_id, `${ride.confirmed ? "The ride's pickup spot changed" : "The recipient confirmed where to be picked up"} for order ${(await client.query<{ n: string }>("SELECT order_number AS n FROM orders WHERE id = $1", [ride.order_id])).rows[0].n}: ${bookingTime(at)}, ${km} km from the service. Assign a driver if there isn't one.`],
    );
    await client.query("COMMIT");
    return { pickupAt: at.toISOString(), km };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Admin gives a ride to a driver (or takes it away: null). Says what's wrong, or "". */
export async function assignRideDriver(rideId: string, driverId: string | null, db: Db = getDb()): Promise<string> {
  if (driverId) {
    const driver = await db.query<{ ok: boolean }>(
      `SELECT profiles.active AND profiles.vehicle_class IS NOT NULL
              AND array_position(ARRAY['economy', 'comfort', 'luxury'], profiles.vehicle_class)
                  >= array_position(ARRAY['economy', 'comfort', 'luxury'], rides.class) AS ok
         FROM delivery_profiles profiles, service_rides rides WHERE profiles.user_id = $1 AND rides.id = $2`,
      [driverId, rideId],
    );
    if (!driver.rows[0]?.ok) return "Choose an active driver whose car is this class or better.";
  }
  const updated = await db.query(
    "UPDATE service_rides SET driver_id = $2 WHERE id = $1 AND status = 'waiting' RETURNING order_id",
    [rideId, driverId],
  );
  return updated.rowCount ? "" : "The ride has started or ended, so its driver can't change.";
}

/** A driver's next step on a ride. */
export type RideStep = "picked_up" | "dropped_off" | "home_picked_up" | "home_dropped_off";

const stepFrom: Record<RideStep, { from: RideStatus; to: (roundTrip: boolean) => RideStatus; column: string; message: string }> = {
  picked_up: { from: "waiting", to: () => "to_service", column: "picked_up_at", message: "is on the way to the service" },
  dropped_off: { from: "to_service", to: (roundTrip) => (roundTrip ? "at_service" : "done"), column: "dropped_at", message: "arrived at the service" },
  home_picked_up: { from: "at_service", to: () => "going_home", column: "home_picked_up_at", message: "is on the way home" },
  home_dropped_off: { from: "going_home", to: () => "done", column: "done_at", message: "is home" },
};

/** Moves a driver's ride on one step, and tells the buyer and admin. Says what's wrong, or "". */
export async function advanceRide(driverId: string, rideId: string, step: RideStep): Promise<string> {
  const rule = stepFrom[step];
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const found = await client.query<{ status: RideStatus; round_trip: boolean; order_id: string; customer_id: string; order_number: string; recipient: string }>(
      `SELECT rides.status, rides.round_trip, rides.order_id::text, orders.customer_id::text, orders.order_number,
              deliveries.recipient_name AS recipient
         FROM service_rides rides JOIN orders ON orders.id = rides.order_id
         JOIN order_deliveries deliveries ON deliveries.order_id = rides.order_id
        WHERE rides.id = $1 AND rides.driver_id = $2 FOR UPDATE OF rides`,
      [rideId, driverId],
    );
    const ride = found.rows[0];
    if (!ride) {
      await client.query("ROLLBACK");
      return "This ride isn't yours.";
    }
    if (ride.status !== rule.from) {
      await client.query("ROLLBACK");
      return "The ride has already moved on. Refresh the page.";
    }
    const next = rule.to(ride.round_trip);
    await client.query(
      `UPDATE service_rides SET status = $2, ${rule.column} = now()${next === "done" && rule.column !== "done_at" ? ", done_at = now()" : ""} WHERE id = $1`,
      [rideId, next],
    );
    const message = `Ride for order ${ride.order_number}: ${ride.recipient.split(" ")[0] || "the recipient"} ${rule.message}.`;
    await client.query(
      `INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, 'order_status_updated', $3)`,
      [ride.customer_id, ride.order_id, message],
    );
    await client.query(
      `INSERT INTO user_notifications (recipient_role, order_id, event_type, message) VALUES ('admin', $1, 'order_status_updated', $2)`,
      [ride.order_id, message],
    );
    await client.query("COMMIT");
    return "";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** A driver's rides still to give, soonest first, with where to go. */
export async function driverRides(driverId: string) {
  const result = await getDb().query<RideRow & {
    order_number: string; recipient_name: string; recipient_phone: string; business_name: string; service_name: string;
    starts_at: Date; service_latitude: number; service_longitude: number; service_address: string;
  }>(
    `${rideSelectWith(`orders.order_number, deliveries.recipient_name, deliveries.phone AS recipient_phone, bookings.business_name,
              bookings.service_name, bookings.starts_at, deliveries.latitude AS service_latitude, deliveries.longitude AS service_longitude,
              deliveries.address_line_1 || ', ' || deliveries.city AS service_address,`)}
       JOIN orders ON orders.id = rides.order_id
       JOIN service_bookings bookings ON bookings.order_id = rides.order_id
       JOIN order_deliveries deliveries ON deliveries.order_id = rides.order_id
      WHERE rides.driver_id = $1 AND rides.status NOT IN ('done', 'cancelled') AND orders.payment_status IN ('paid', 'unpaid')
      ORDER BY bookings.starts_at`,
    [driverId],
  );
  return result.rows.map((row) => ({
    ...toRide(row, false),
    orderNumber: row.order_number, recipientName: row.recipient_name, recipientPhone: row.recipient_phone,
    businessName: row.business_name, serviceName: row.service_name, startsAt: row.starts_at.toISOString(),
    service: { latitude: row.service_latitude, longitude: row.service_longitude, address: row.service_address },
  }));
}
export type DriverRide = Awaited<ReturnType<typeof driverRides>>[number];

/**
 * On the booking day, texts recipients who haven't pinned their pickup spot yet (once, at least an
 * hour before the booking). Runs on the notification timer.
 */
export async function remindRides(origin = "") {
  const db = getDb();
  const due = await db.query<{ id: string; phone: string; recipient_name: string; business_name: string; starts_at: Date; service_code: string }>(
    `UPDATE service_rides rides SET reminded_at = now()
       FROM service_bookings bookings, order_deliveries deliveries, orders
      WHERE bookings.order_id = rides.order_id AND deliveries.order_id = rides.order_id AND orders.id = rides.order_id
        AND rides.reminded_at IS NULL AND rides.pickup_confirmed_at IS NULL AND rides.status = 'waiting'
        AND orders.payment_status IN ('paid', 'unpaid')
        AND (bookings.starts_at AT TIME ZONE 'Africa/Addis_Ababa')::date = (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
        AND bookings.starts_at > now() + interval '1 hour'
      RETURNING rides.id::text, deliveries.phone, deliveries.recipient_name, bookings.business_name, bookings.starts_at, bookings.service_code`,
  );
  const site = publicSiteUrl(origin || process.env.AUTH_URL || "");
  for (const ride of due.rows) {
    await sendSms(
      ride.phone,
      `Mesob: Hi ${ride.recipient_name.split(" ")[0] || "there"}, a car is coming to take you to ${ride.business_name} today (${bookingTime(ride.starts_at)}). ` +
      `Tell us where to pick you up: ${site}/s/${ride.service_code} (code ${formatGiftCode(ride.service_code)}).`,
    ).catch((error: unknown) => console.error("[mesbo] Ride reminder SMS failed:", error instanceof Error ? error.message : error));
  }
}

export const rideClassLabel = (ride: Pick<OrderRide, "class" | "roundTrip">) => `${rideClassNames[ride.class]} ride${ride.roundTrip ? ", there and back" : " to the service"}`;
