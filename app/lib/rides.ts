// Rides to a booked service: Mesob's drivers take the recipient from where they are to the service,
// and home again when the buyer added that. Each class has a fixed fare (one way), set by the admin.

export const rideClasses = ["economy", "comfort", "luxury"] as const;
export type RideClass = (typeof rideClasses)[number];
export const isRideClass = (value: unknown): value is RideClass => rideClasses.includes(value as RideClass);

export const rideClassNames: Record<RideClass, string> = { economy: "Economy", comfort: "Comfort", luxury: "Luxury" };
export const rideClassHints: Record<RideClass, string> = {
  economy: "A clean, simple car",
  comfort: "A newer, roomier car",
  luxury: "A premium car for a special day",
};

/** A class customers can choose: its fare one way, and how far from the service it picks up. */
export type RideOffer = { class: RideClass; fare: number; maxKm: number };
/** The admin's settings for one class. */
export type RideClassSetting = RideOffer & { enabled: boolean };

export type RideStatus = "waiting" | "to_service" | "at_service" | "going_home" | "done" | "cancelled";

/** A ride as an order shows it. */
export type OrderRide = {
  id: string;
  class: RideClass;
  roundTrip: boolean;
  fare: number;
  status: RideStatus;
  pickup?: { latitude: number; longitude: number; address: string; km: number; at: string; confirmedAt: string };
  driver?: { id: string; name: string; phone: string | null; car: string | null };
};

export const rideStatusText: Record<RideStatus, string> = {
  waiting: "Waiting for the pickup",
  to_service: "On the way to the service",
  at_service: "At the service",
  going_home: "On the way home",
  done: "Finished",
  cancelled: "Cancelled",
};

/** The fare for a ride: one way, or there and back. */
export const rideFare = (fare: number, roundTrip: boolean) => Math.round(fare * (roundTrip ? 2 : 1) * 100) / 100;

/** When to pick someone up: early enough to arrive 10 minutes before, at about 25 km/h in town. */
export function pickupTime(startsAt: Date, km: number): Date {
  const minutes = Math.ceil((km / 25) * 60) + 10;
  const at = new Date(startsAt.getTime() - minutes * 60_000);
  at.setMinutes(Math.floor(at.getMinutes() / 5) * 5, 0, 0);
  return at;
}

export function checkRideClasses(value: unknown): RideClassSetting[] | { error: string } {
  if (!Array.isArray(value)) return { error: "Send the ride classes as a list." };
  const settings: RideClassSetting[] = [];
  for (const entry of value) {
    const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    if (!isRideClass(item.class)) return { error: "Choose a known ride class." };
    const fare = Number(item.fare);
    const maxKm = Number(item.maxKm);
    const name = rideClassNames[item.class];
    if (!Number.isFinite(fare) || fare < 0 || fare > 100_000) return { error: `${name}: enter a fare from 0 to 100,000 birr.` };
    if (!Number.isFinite(maxKm) || maxKm <= 0 || maxKm > 200) return { error: `${name}: pickups may be up to 1–200 km from the service.` };
    if (item.enabled === true && fare <= 0) return { error: `${name}: set a fare before turning it on.` };
    settings.push({ class: item.class, fare: Math.round(fare * 100) / 100, maxKm: Math.round(maxKm * 10) / 10, enabled: item.enabled === true });
  }
  return settings;
}
