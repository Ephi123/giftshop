import { limits } from "./validation";
import { isDate, saleLimits } from "./holidaySale";
import { tKey } from "./i18n";

// Services (spa, hair, photography…) that service owners sell through Mesbo. A
// customer books one for a day and time, for themselves or someone else, together
// with products from the shop that its owner offers, if the customer likes.

/** Offered when the admin creates a service owner; "Other" lets them type one. */
export const serviceTypes = [
  tKey("Spa & massage"), tKey("Hair salon"), tKey("Barber"), tKey("Nails & makeup"), tKey("Photography"),
  tKey("Restaurant & café"), tKey("Decoration"), tKey("Music & DJ"), tKey("Fitness"), tKey("Trips & tours"),
];

const typeIcons: Record<string, string> = {
  "Spa & massage": "💆", "Hair salon": "💇", Barber: "💈", "Nails & makeup": "💅", Photography: "📷",
  "Restaurant & café": "🍽️", Decoration: "🎈", "Music & DJ": "🎵", Fitness: "🏋️", "Trips & tours": "🧭",
};
export const serviceTypeIcon = (type: string) => typeIcons[type] || "✨";

/** Kinds in the order of the list above; the ones typed by the admin come after, A–Z. */
export const compareServiceTypes = (a: string, b: string) => {
  const rank = (type: string) => (serviceTypes.indexOf(type) + 1 || serviceTypes.length + 1);
  return rank(a) - rank(b) || a.localeCompare(b);
};

/** The kinds customers can book now, for the menu. */
export type ServiceKinds = { kinds: { type: string; count: number }[]; packages: number; onSale: number };

/** /services with a category chosen; "packages" stands for every package. */
export const servicesLink = (kind: string) => `/services?kind=${encodeURIComponent(kind)}`;

/** Index: 0 = Sunday … 6 = Saturday, as in openDays. */
export const weekDays = [tKey("Sunday"), tKey("Monday"), tKey("Tuesday"), tKey("Wednesday"), tKey("Thursday"), tKey("Friday"), tKey("Saturday")];

export const serviceLimits = {
  businessName: { min: 2, max: 80 }, serviceType: { min: 2, max: 40 },
  name: { min: 2, max: 80 }, description: { min: 10, max: 1000 },
  images: 6, maxPrice: 1_000_000, packageItems: 12, products: 12, daysAhead: 180, review: 500,
} as const;

export type ServicePoint = { latitude: number; longitude: number };

export type Service = {
  id: string;
  name: string;
  description: string;
  /** Birr; the sale price while the owner has a sale on it. */
  price: number;
  /** The usual price, during a sale. */
  regularPrice?: number;
  sale?: { name: string; nameAm: string; endsOn: string };
  /** From the people who had it; missing until someone rated it. */
  rating?: { average: number; count: number };
  /** The first one is the main picture. Lists carry only that one. */
  images: string[];
  addressLine1: string;
  city: string;
  region: string;
  latitude: number;
  longitude: number;
  /** 0 = Sunday … 6 = Saturday. */
  openDays: number[];
  /** "09:00", Ethiopian local time (24 h). */
  openFrom: string;
  openTo: string;
  durationMinutes: number | null;
  /** A service package: the owner's services in it. Empty for a single service. */
  includes: { id: string; name: string }[];
  /** Shop products the owner offers with it; customers may add them, or not. */
  productIds: string[];
  businessName: string;
  serviceType: string;
};

/** What someone who had the service said about it. Only their first name is shown. */
export type ServiceRating = { name: string; stars: number; text: string; ratedAt: string };
export type ServiceDetails = Service & { reviews: ServiceRating[] };

/** Mesbo checks each service before customers see it, and again after the owner changes it. */
export type ServiceReview = "waiting" | "approved" | "not-approved";

/**
 * A service as its owner sees it: price is theirs (before Mesbo's amount and any sale),
 * with the percent off today and what customers pay once it is approved.
 */
export type OwnerService = Omit<Service, "regularPrice" | "sale"> & {
  isActive: boolean; hiddenByAdmin: boolean; salePercent: number | null;
  review: ServiceReview; reviewNote: string | null; adminFee: number; customerPrice: number;
};

/** A service waiting for the admin, with everything they need to judge it. */
export type ServiceForReview = Omit<Service, "regularPrice" | "sale" | "rating"> & {
  ownerName: string; ownerPhone: string; adminFee: number; updatedAt: string; changed: boolean;
  /** Whether Mesbo accepted the owner's papers: until then an approved service still isn't shown. */
  papersOk: boolean;
  /** The shop products offered with it. */
  productNames: string[];
};

/** The admin's amount on top of the owner's price, in birr. */
export function checkAdminFee(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= serviceLimits.maxPrice ? Math.round(value * 100) / 100 : null;
}

/** What customers pay: the owner's price (after their sale) and Mesbo's amount. */
export const customerPrice = (ownerPrice: number, adminFee: number) => Math.round((ownerPrice + adminFee) * 100) / 100;

/** A service owner's own sale. One at a time, like the shop's holiday sale. */
export type ServiceSale = {
  name: string;
  nameAm: string;
  percent: number;
  /** First and last day (YYYY-MM-DD), in Ethiopian time. */
  startsOn: string;
  endsOn: string;
  enabled: boolean;
  /** Empty: all their services, also ones added later. */
  serviceIds: string[];
};

/** What the owner fills in. */
export type ServiceInput = Omit<Service, "id" | "includes" | "businessName" | "serviceType" | "regularPrice" | "sale" | "rating"> & {
  includedServiceIds: string[];
  isActive: boolean;
};

export type BookingStatus = "booked" | "done";

/** The service part of an order, for the customer and the admin. */
export type OrderService = {
  serviceId: string | null;
  name: string;
  businessName: string;
  businessPhone: string;
  serviceType: string;
  price: number;
  includes: string[];
  startsAt: string;
  forSelf: boolean;
  status: BookingStatus;
  completedAt?: string;
  recipientTextedAt?: string;
  /** Not given to the delivery person. */
  code?: string;
  /** Where the customer rates a finished service they booked for themselves. */
  ratingLink?: string;
  stars?: number;
};

export type OwnerBooking = {
  id: string;
  orderNumber: string;
  serviceName: string;
  includes: string[];
  price: number;
  startsAt: string;
  forSelf: boolean;
  customerName: string;
  recipientName: string;
  recipientPhone: string;
  status: BookingStatus;
  completedAt: string | null;
  /** The products that come with it (maybe none), and whether they have reached the owner. */
  products: { name: string; quantity: number; unit: "piece" | "kg"; image: string }[];
  productsArrived: boolean;
  hasMessage: boolean;
  stars: number | null;
  review: string | null;
};

/** The chosen service, kept in the browser until the order is placed. */
export type ServiceBookingDraft = {
  service: Pick<Service, "id" | "name" | "price" | "regularPrice" | "businessName" | "addressLine1" | "city" | "region" | "latitude" | "longitude" | "productIds">;
  date: string;
  time: string;
  forSelf: boolean;
};

export const bookingStorageKey = "mesbo-service-booking";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

export function readBookingDraft(): ServiceBookingDraft | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(bookingStorageKey) || "null") as ServiceBookingDraft | null;
    if (!value || !isUuid(value.service?.id) || typeof value.service.price !== "number" || typeof value.service.name !== "string" ||
        typeof value.service.latitude !== "number" || typeof value.service.longitude !== "number" ||
        typeof value.date !== "string" || !clock.test(value.time)) return null;
    const productIds = Array.isArray(value.service.productIds) ? value.service.productIds.filter(isUuid) : [];
    return { ...value, service: { ...value.service, productIds }, forSelf: value.forSelf === true };
  } catch {
    return null;
  }
}

/** The moment a date and time in Ethiopia (UTC+3, no daylight saving) stand for. */
export const ethiopiaTime = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);

/** A day in Ethiopia as YYYY-MM-DD, some days from now. */
export const ethiopiaDay = (daysFromNow = 0, now = Date.now()) =>
  new Date(now + 3 * 3_600_000 + daysFromNow * 86_400_000).toISOString().slice(0, 10);

/** Bookings start tomorrow, so any products have time to reach the service. */
export const firstBookingDay = () => ethiopiaDay(1);
export const lastBookingDay = () => ethiopiaDay(serviceLimits.daysAhead);

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Every half hour at which the service can start and still finish before closing. */
export function startTimes(service: Pick<Service, "openFrom" | "openTo" | "durationMinutes">): string[] {
  const from = toMinutes(service.openFrom);
  const to = toMinutes(service.openTo);
  const last = Math.max(from, to - (service.durationMinutes ?? 30));
  const times: string[] = [];
  for (let minute = from; minute <= last; minute += 30) {
    times.push(`${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`);
  }
  return times;
}

export function checkBookingTime(service: Pick<Service, "openDays" | "openFrom" | "openTo" | "durationMinutes">, date: unknown, time: unknown): string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) return "Choose the date of the service.";
  if (date < firstBookingDay()) return "Choose a date from tomorrow on.";
  if (date > lastBookingDay()) return "Choose a date within the next 6 months.";
  if (!service.openDays.includes(new Date(`${date}T12:00:00Z`).getUTCDay())) return "They're closed on that day. Choose another one.";
  if (typeof time !== "string" || !startTimes(service).includes(time)) return "Choose a time from the list.";
  return "";
}

/** "Sat, 19 Dec, 3:00 PM" in Ethiopian time. */
export function bookingTime(startsAt: string | Date, lang: "en" | "am" = "en"): string {
  return new Date(startsAt).toLocaleString(lang === "am" ? "am-ET" : "en-GB", {
    timeZone: "Africa/Addis_Ababa", weekday: "short", day: "numeric", month: "short",
    hour: "numeric", minute: "2-digit", hour12: true,
  });
}

/** "15:30" as "3:30 PM". */
export const clockLabel = (time: string, lang: "en" | "am" = "en") =>
  ethiopiaTime("2026-01-01", time).toLocaleTimeString(lang === "am" ? "am-ET" : "en-US", { timeZone: "Africa/Addis_Ababa", hour: "numeric", minute: "2-digit", hour12: true });

export const mapsLink = (point: ServicePoint) => `https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`;

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const isPicture = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 700_000 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value);

export function checkServiceSale(value: unknown): { sale: ServiceSale } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const name = words(raw.name);
  const nameAm = words(raw.nameAm);
  const { percent, startsOn, endsOn } = raw;
  if (!name) return { error: "Enter the name of the sale." };
  if (name.length > saleLimits.name || nameAm.length > saleLimits.name) return { error: "Keep the name of the sale under 60 characters." };
  if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 1 || percent > saleLimits.percent) {
    return { error: "Enter the percent off as a whole number from 1 to 90." };
  }
  if (!isDate(startsOn) || !isDate(endsOn)) return { error: "Choose the first and the last day of the sale." };
  if (endsOn < startsOn) return { error: "The last day can't be before the first day." };
  const ids = raw.serviceIds;
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every(isUuid)) return { error: "Choose the services on sale again." };
  if (raw.allServices !== true && !ids.length) return { error: "Choose at least one service to put on sale." };
  return { sale: { name, nameAm, percent, startsOn, endsOn, enabled: raw.enabled !== false, serviceIds: raw.allServices === true ? [] : [...new Set(ids)] } };
}

export function checkReview(value: unknown): { stars: number; text: string } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const text = words(raw.text);
  if (typeof raw.stars !== "number" || !Number.isInteger(raw.stars) || raw.stars < 1 || raw.stars > 5) return { error: "Choose from 1 to 5 stars." };
  if (text.length > serviceLimits.review) return { error: "Keep your words under 500 characters." };
  return { stars: raw.stars, text };
}

/** Checks what an owner typed; used by the form and again by the server. */
export function checkService(value: unknown): { service: ServiceInput } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const name = words(raw.name);
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const { openDays, openFrom, openTo, durationMinutes, latitude, longitude } = raw;
  const price = typeof raw.price === "number" ? Math.round(raw.price * 100) / 100 : NaN;
  if (name.length < serviceLimits.name.min || name.length > serviceLimits.name.max) return { error: "Give the service a name (2–80 characters)." };
  if (!(price >= 1 && price <= serviceLimits.maxPrice)) return { error: "Enter a price in birr, from 1 to 1,000,000." };
  if (description.length < serviceLimits.description.min || description.length > serviceLimits.description.max) {
    return { error: "Describe the service in 10–1000 characters." };
  }
  if (!Array.isArray(raw.images) || !raw.images.length) return { error: "Add at least one photo." };
  if (raw.images.length > serviceLimits.images) return { error: `Add up to ${serviceLimits.images} photos.` };
  if (!raw.images.every(isPicture)) return { error: "One of the photos can't be used. Add it again." };
  const ids = Array.isArray(raw.includedServiceIds) ? raw.includedServiceIds : [];
  if (!ids.every(isUuid) || new Set(ids).size !== ids.length || ids.length > serviceLimits.packageItems) return { error: "Choose the services in this package again." };
  if (raw.isPackage === true && ids.length < 2) return { error: "A package needs at least two of your services." };
  const productIds = Array.isArray(raw.productIds) ? raw.productIds : [];
  if (!productIds.every(isUuid) || new Set(productIds).size !== productIds.length || productIds.length > serviceLimits.products) {
    return { error: "Choose up to 12 gifts to offer with it." };
  }
  const addressLine1 = words(raw.addressLine1);
  const city = words(raw.city);
  const region = words(raw.region);
  if (addressLine1.length < limits.addressLine1.min || addressLine1.length > limits.addressLine1.max) return { error: "Enter the street address or a landmark." };
  if (city.length < limits.city.min || city.length > limits.city.max) return { error: "Enter the city." };
  if (region.length < limits.region.min || region.length > limits.region.max) return { error: "Enter the sub-city or region." };
  if (typeof latitude !== "number" || typeof longitude !== "number" || !(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) {
    return { error: "Pin the place on the map, so people can find it." };
  }
  if (!Array.isArray(openDays) || !openDays.length || new Set(openDays).size !== openDays.length ||
      !openDays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) return { error: "Choose at least one open day." };
  if (typeof openFrom !== "string" || typeof openTo !== "string" || !clock.test(openFrom) || !clock.test(openTo) || openFrom >= openTo) {
    return { error: "The closing time must be after the opening time." };
  }
  const duration = durationMinutes === null || durationMinutes === undefined ? null : durationMinutes;
  if (duration !== null && (typeof duration !== "number" || !Number.isInteger(duration) || duration < 5 || duration > 1440)) {
    return { error: "Enter how long it takes in minutes (5–1440), or leave it empty." };
  }
  if (duration !== null && duration > toMinutes(openTo) - toMinutes(openFrom)) return { error: "The service takes longer than the opening hours." };
  return {
    service: {
      name, description, price, images: raw.images, includedServiceIds: ids, productIds, addressLine1, city, region,
      latitude: Math.round(latitude * 1e6) / 1e6, longitude: Math.round(longitude * 1e6) / 1e6,
      openDays: [...openDays].sort(), openFrom, openTo, durationMinutes: duration, isActive: raw.isActive !== false,
    },
  };
}
