import { shippingKm, type ShippingPoint } from "./shipping";

// The cities Mesob delivers to, set in Admin → Shipping. A city is a name, a centre and how far
// from it deliveries go, so a map pin outside is refused as well as another city's name.

export type DeliveryCity = { id: string; name: string; nameAm: string; latitude: number; longitude: number; radiusKm: number };
export type AdminDeliveryCity = DeliveryCity & { active: boolean };
export type DeliveryCityInput = Omit<AdminDeliveryCity, "id">;

export const cityLimits = { name: { min: 2, max: 60 }, radiusKm: { min: 1, max: 200 } } as const;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const findCity = <City extends DeliveryCity>(cities: City[], name: string): City | undefined =>
  cities.find((city) => same(city.name, name) || (city.nameAm !== "" && same(city.nameAm, name)));

const inside = (city: DeliveryCity, pin: ShippingPoint) => shippingKm(city, pin) <= city.radiusKm;

/** The city a pin is in (the one with the nearest centre, where two meet). */
export const cityAt = (cities: DeliveryCity[], pin: ShippingPoint): DeliveryCity | undefined =>
  cities.filter((city) => inside(city, pin)).sort((a, b) => shippingKm(a, pin) - shippingKm(b, pin))[0];

/** Whether Mesob delivers there: the city as it is listed, or what is wrong. */
export function checkDeliveryPlace(cities: DeliveryCity[], cityName: string, pin: ShippingPoint | null): { city: DeliveryCity } | { error: string; field: "city" | "pin" } {
  const names = cities.map((city) => city.name).join(", ");
  const city = findCity(cities, cityName);
  if (!city) return { error: `We deliver only in ${names} for now. Choose one of these.`, field: "city" };
  if (pin && !inside(city, pin)) {
    const other = cityAt(cities, pin);
    return { error: other ? `The map pin is in ${other.name}, not ${city.name}. Change the city or move the pin.` : `The map pin is outside where we deliver: ${names}. Move the pin.`, field: "pin" };
  }
  return { city };
}

// Ethiopia's border, roughly (within some 20 km): [longitude, latitude] going round.
const ethiopiaBorder: [number, number][] = [
  [36.54, 14.26], [37.29, 14.45], [37.91, 14.88], [38.45, 14.42], [39.03, 14.64], [39.34, 14.53], [40.03, 14.52],
  [40.9, 14.12], [41.56, 13.43], [42.0, 12.85], [42.4, 12.47], [41.95, 11.98], [41.75, 11.36], [42.78, 11.0], [42.95, 10.97],
  [43.3, 9.59], [44.0, 9.0], [46.95, 7.99], [47.98, 7.99], [45.0, 5.05], [44.0, 4.95], [42.85, 4.3], [42.06, 4.17], [41.86, 3.92],
  [40.77, 4.26], [39.85, 3.84], [39.05, 3.52], [38.1, 3.6], [36.86, 4.45], [35.95, 4.62], [35.82, 5.34], [35.3, 5.51], [34.71, 6.6],
  [34.0, 7.23], [33.0, 7.79], [33.22, 8.39], [34.1, 8.61], [34.07, 9.45], [34.28, 10.55], [34.73, 10.91], [35.26, 12.08],
  [35.69, 12.67], [36.12, 12.73], [36.45, 13.36], [36.54, 14.26],
];

/** Whether a pin is in Ethiopia (with the border drawn roughly). */
export function inEthiopia(pin: ShippingPoint): boolean {
  let inside = false;
  for (let i = 0, j = ethiopiaBorder.length - 1; i < ethiopiaBorder.length; j = i++) {
    const [xi, yi] = ethiopiaBorder[i];
    const [xj, yj] = ethiopiaBorder[j];
    if ((yi > pin.latitude) !== (yj > pin.latitude) && pin.longitude < ((xj - xi) * (pin.latitude - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Where an order may go. Customers in Ethiopia: one of the delivery cities. Customers abroad may
 * also send to any other place in Ethiopia: the town as they typed it, with a map pin (the fee is
 * by kilometre). city is null for such a place.
 */
export function checkOrderPlace(cities: DeliveryCity[], cityName: string, pin: ShippingPoint | null, abroad: boolean):
  { city: DeliveryCity | null } | { error: string; field: "city" | "pin" } {
  if (!abroad) return checkDeliveryPlace(cities, cityName, pin);
  const listed = findCity(cities, cityName);
  if (listed) return checkDeliveryPlace(cities, cityName, pin);
  if (pin) {
    const at = cityAt(cities, pin);
    if (at) return { city: at };
  }
  if (!words(cityName)) return { error: "Write the town or village they live in.", field: "city" };
  if (!pin) return { error: "Pin where they live on the map, so we can work out the delivery fee.", field: "pin" };
  if (!inEthiopia(pin)) return { error: "The map pin is outside Ethiopia. We deliver only in Ethiopia: move the pin.", field: "pin" };
  return { city: null };
}

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const within = (value: unknown, limit: number): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

/** A city from the admin's form. */
export function checkCity(value: unknown): { city: DeliveryCityInput } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const name = words(raw.name), nameAm = words(raw.nameAm);
  if (name.length < cityLimits.name.min || name.length > cityLimits.name.max || !/\p{L}/u.test(name)) return { error: "Enter the city's name." };
  if (name.includes(",")) return { error: "Write one city at a time, without a comma." };
  if (nameAm.length > cityLimits.name.max) return { error: "The Amharic name is too long." };
  if (!within(raw.latitude, 90) || !within(raw.longitude, 180)) return { error: "Pin the middle of the city on the map." };
  const { min, max } = cityLimits.radiusKm;
  if (typeof raw.radiusKm !== "number" || !(raw.radiusKm >= min && raw.radiusKm <= max)) return { error: `Enter how far from the middle you deliver: ${min} to ${max} km.` };
  return { city: { name, nameAm, latitude: raw.latitude, longitude: raw.longitude, radiusKm: Math.round(raw.radiusKm * 10) / 10, active: raw.active !== false } };
}
