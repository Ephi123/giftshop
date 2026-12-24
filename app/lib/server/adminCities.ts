import type { Session } from "next-auth";
import { adminCityLimit } from "../adminAccess";
import { getDb } from "./db";

/**
 * Admins limited to some delivery cities. A place is in a city when its city name is the city's
 * (checkout writes the delivery city's own name) or its map pin is inside the city's circle.
 * Every SQL piece here takes the cities as one uuid[] parameter, written as `$n`.
 */

/** The cities this admin is limited to, or null for every city. */
export const cityLimitOf = (session: Session) => adminCityLimit(session.user);

const distanceKm = (lat: string, lng: string, cityLat: string, cityLng: string) =>
  `(6371 * 2 * asin(sqrt(power(sin(radians(${cityLat} - ${lat}) / 2), 2)
     + cos(radians(${lat})) * cos(radians(${cityLat})) * power(sin(radians(${cityLng} - ${lng}) / 2), 2))))`;

/** A place (city name and optional pin) inside one of the cities in `param`. */
export function placeInCities(city: string, lat: string, lng: string, param: string) {
  return `EXISTS (
    SELECT 1 FROM delivery_cities scope_city
     WHERE scope_city.id = ANY(${param}::uuid[])
       AND (lower(scope_city.name) = lower(${city})
         OR (${lat} IS NOT NULL AND ${lng} IS NOT NULL
             AND ${distanceKm(lat, lng, "scope_city.latitude", "scope_city.longitude")} <= scope_city.radius_km)))`;
}

/** An order (as `orders`) whose recipient, or booked service, is in the cities. */
export function orderInCities(param: string, orderId = "orders.id") {
  return `EXISTS (
    SELECT 1 FROM order_deliveries scope_delivery
     WHERE scope_delivery.order_id = ${orderId}
       AND ${placeInCities("scope_delivery.city", "scope_delivery.latitude", "scope_delivery.longitude", param)})`;
}

/** A service owner with a service in the cities. */
export function serviceOwnerInCities(ownerId: string, param: string) {
  return `EXISTS (
    SELECT 1 FROM services scope_service
     WHERE scope_service.owner_id = ${ownerId} AND scope_service.removed_at IS NULL
       AND ${placeInCities("scope_service.city", "scope_service.latitude", "scope_service.longitude", param)})`;
}

/** A shop owner whose shop is in the cities. */
export const shopOwnerInCities = (ownerId: string, param: string) =>
  `EXISTS (SELECT 1 FROM shop_owner_profiles scope_shop WHERE scope_shop.user_id = ${ownerId} AND scope_shop.city_id = ANY(${param}::uuid[]))`;

/** A delivery person who works in the cities. */
export const driverInCities = (userId: string, param: string) =>
  `EXISTS (SELECT 1 FROM delivery_profiles scope_driver WHERE scope_driver.user_id = ${userId} AND scope_driver.city_id = ANY(${param}::uuid[]))`;

/** A support conversation about an order in the cities, or from a customer with an order there. */
export function conversationInCities(conversation: string, param: string) {
  return `(${conversation}.order_id IS NOT NULL AND ${orderInCities(param, `${conversation}.order_id`)}
    OR EXISTS (SELECT 1 FROM orders scope_order WHERE scope_order.customer_id = ${conversation}.customer_id AND ${orderInCities(param, "scope_order.id")}))`;
}

/** Whether one row passes a city check; true when the admin has no city limit. */
export async function allowedInCities(cities: string[] | null, sql: string, id: string): Promise<boolean> {
  if (!cities) return true;
  const result = await getDb().query(`SELECT 1 WHERE ${sql}`, [id, cities]);
  return Boolean(result.rowCount);
}

export const outsideCities = "This is outside the cities your admin access covers.";

/** What an admin action is about, to check it against the admin's cities. */
export type CityTarget = "shopOwner" | "serviceOwner" | "service" | "product" | "package" | "shopRating" | "serviceReview" | "withdrawal";

const targetSql: Record<CityTarget, string> = {
  shopOwner: shopOwnerInCities("$1::uuid", "$2"),
  serviceOwner: serviceOwnerInCities("$1::uuid", "$2"),
  service: `EXISTS (SELECT 1 FROM services scope_s WHERE scope_s.id = $1::uuid AND ${placeInCities("scope_s.city", "scope_s.latitude", "scope_s.longitude", "$2")})`,
  product: `EXISTS (SELECT 1 FROM products scope_p WHERE scope_p.id = $1::uuid AND ${shopOwnerInCities("scope_p.owner_id", "$2")})`,
  package: `EXISTS (SELECT 1 FROM packages scope_k WHERE scope_k.id = $1::uuid AND ${shopOwnerInCities("scope_k.owner_id", "$2")})`,
  // A shop owner's product in the cities, or Mesob's own product sent to an order there.
  shopRating: `EXISTS (SELECT 1 FROM shop_ratings scope_r WHERE scope_r.id = $1::uuid
    AND (scope_r.owner_id IS NOT NULL AND ${shopOwnerInCities("scope_r.owner_id", "$2")}
      OR scope_r.owner_id IS NULL AND ${orderInCities("$2", "scope_r.order_id")}))`,
  serviceReview: `EXISTS (SELECT 1 FROM service_bookings scope_b WHERE scope_b.id = $1::uuid AND ${serviceOwnerInCities("scope_b.owner_id", "$2")})`,
  withdrawal: `EXISTS (SELECT 1 FROM shop_withdrawals scope_w WHERE scope_w.id = $1::uuid
    AND (scope_w.kind = 'shop' AND ${shopOwnerInCities("scope_w.owner_id", "$2")}
      OR scope_w.kind = 'service' AND ${serviceOwnerInCities("scope_w.owner_id", "$2")}))`,
};

/**
 * A 403 answer when the admin is limited to cities and this isn't in them; null when it may go on
 * (also for a malformed id, which the route itself turns away).
 */
export async function guardCity(session: Session, target: CityTarget, id: unknown) {
  const cities = cityLimitOf(session);
  if (!cities || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  if (await allowedInCities(cities, targetSql[target], id)) return null;
  const { NextResponse } = await import("next/server");
  return NextResponse.json({ error: outsideCities }, { status: 403 });
}
