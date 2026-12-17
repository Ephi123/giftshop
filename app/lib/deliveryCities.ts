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
