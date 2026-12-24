import { randomBytes, randomUUID, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { requireRoles } from "../../lib/server/access";
import { cityLimitOf, orderInCities } from "../../lib/server/adminCities";
import { SHOP_MARKUP_SQL } from "../../lib/server/markups";
import { addRide, loadOrderRides, loadRideOffers } from "../../lib/server/rides";
import { isRideClass, rideClassNames, rideFare } from "../../lib/rides";
import { keepsakeFee } from "../../lib/keepsake";
import { loadKeepsakeTiers } from "../../lib/server/keepsake";
import { spendDiscountFor, spendStepFor } from "../../lib/spendDiscount";
import { loadSpendDiscount } from "../../lib/server/spendDiscount";
import { canAdmin } from "../../lib/adminAccess";
import { isGiftRecord } from "../../lib/gifts";
import { formatGiftCode } from "../../lib/giftCode";
import { newGiftCode } from "../../lib/server/giftCode";
import { chapaMinimum } from "../../lib/server/chapa";
import { isPaymentMethod, paymentFee, paymentMethodNames } from "../../lib/paymentMethods";
import { pricingFor } from "../../lib/server/pricing";
import {
  addOrderPlacedNotification,
  afterOrderConfirmed,
  cancelPendingOrder,
  releaseStalePendingOrders,
  paymentOptions,
  siteOrigin,
  startOrderPayment,
} from "../../lib/server/payments";
import { convertFromEtb } from "../../lib/money";
import { ensureSchema, getDb } from "../../lib/server/db";
import { normalizePhone } from "../../lib/server/accounts";
import { firstError, hasErrors, limits, validateDelivery, validateGiftMessage } from "../../lib/validation";
import type { GiftReply, ShopOrder } from "../../lib/shop";
import { choicePrice } from "../../lib/shop";
import { formatQuantity, isStoredQuantity, isValidQuantity, lineTotal, quantityStep, roundQuantity, soldByAmount, type SaleUnit, unitField, asSaleUnit } from "../../lib/units";
import { itemsTotal, packageLimits, scaleToBudget, type PackageContent, type ShopPackage } from "../../lib/packages";
import { loadPackages } from "../../lib/server/packages";
import { formatMoney } from "../../lib/money";
import { percentOff, putOnSale } from "../../lib/holidaySale";
import { loadActiveSale } from "../../lib/server/holidaySale";
import { isParcelSize, quoteShipping, type ShippingItem, type ShippingPoint, type ShippingRates } from "../../lib/shipping";
import { checkBookingTime, ethiopiaTime, isUuid } from "../../lib/services";
import { addBooking, loadBookableService, ratingPath, textAboutBooking } from "../../lib/server/services";
import { recordShopSales, soldProducts } from "../../lib/server/shopOwners";
import { sellersForOrders } from "../../lib/server/trust";
import { checkOrderPlace } from "../../lib/deliveryCities";
import { loadDeliveryCities } from "../../lib/server/deliveryCities";
import { loadShippingRates } from "../../lib/server/shipping";
import { newKey, putFile, storageEnabled } from "../../lib/server/storage";
import { type BagLine, percentOf } from "../../lib/dealers";
import { recordDealerEarnings, resolveOrderCodes } from "../../lib/server/dealers";

const scrypt = promisify(scryptCallback);

type OrderRequest = {
  items?: unknown;
  packages?: unknown;
  delivery?: unknown;
  gift?: unknown;
  /** Products bought for themselves, not as a gift. */
  forSelf?: unknown;
  /** A gift: text the recipient a link to confirm where to deliver it. */
  notifyRecipient?: unknown;
  /** The shipping fee (birr) the customer saw; the order is refused if it changed. */
  shippingFee?: unknown;
  /** What the customer saw the gifts cost (birr); the order is refused if prices changed. */
  subtotal?: unknown;
  /** Mesob's service charge on the bag (birr) the customer saw; the order is refused if it changed. */
  serviceCharge?: unknown;
  /** A booked service: { id, date, time, forSelf, textRecipient }. The products go to its place. */
  service?: unknown;
  /** A ride to the booked service: { class, roundTrip, fare } (fare: the birr the customer saw). */
  ride?: unknown;
  /** The epoxy QR keepsake's charge the buyer saw (a gift with a message), to catch a changed price. */
  keepsakeFee?: unknown;
  /** "payo" or "chapa"; without it, the first way this customer can pay. */
  paymentMethod?: unknown;
  /** The payment's fee (birr) the customer saw (Chapa in Ethiopia); the order is refused if it changed. */
  paymentFee?: unknown;
  /** A promo code, and the discount (birr) the customer saw; the order is refused if it changed. */
  promoCode?: unknown;
  promoDiscount?: unknown;
  /** The spend discount (birr) the customer saw; the order is refused if it changed. */
  spendDiscount?: unknown;
  /** The dealer whose link (or code) brought them; a code that no longer works isn't counted. */
  dealerCode?: unknown;
};

// A package in the bag: an admin package (optionally scaled to a budget in birr), or
// the customer's own named mix. The server prices both from current product prices.
type RequestedPackage =
  | { kind: "package"; packageId: string; budget?: number; quantity: number }
  | { kind: "custom"; name: string; items: { productId: string; quantity: number }[]; quantity: number };

type ResolvedPackage = { packageId: string | null; from: "owner" | "mesob" | "custom"; name: string; image: string; price: number; contents: PackageContent[]; quantity: number };

type LockedProduct = {
  id: string; category_id: string; owner_id: string | null; name: string; price: number; stock_quantity: number; is_active: boolean;
  regularPrice?: number; sale_unit: SaleUnit; unit_step: number; image: string | null;
  /** Its size for delivery, and where it is sent from (its shop's city; null: Mesob's shop). */
  parcel: string; origin: ShippingPoint | null;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePackages(value: unknown): RequestedPackage[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > packageLimits.perOrder) return null;
  const packages: RequestedPackage[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) return null;
    const entry = raw as Record<string, unknown>;
    const quantity = entry.quantity;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) return null;
    if (entry.kind === "package") {
      if (typeof entry.packageId !== "string" || !uuidPattern.test(entry.packageId)) return null;
      const budget = entry.budget;
      if (budget !== undefined && (typeof budget !== "number" || !Number.isFinite(budget) || budget <= 0 || budget > 1_000_000)) return null;
      packages.push({ kind: "package", packageId: entry.packageId, ...(typeof budget === "number" ? { budget } : {}), quantity });
    } else if (entry.kind === "custom") {
      const name = typeof entry.name === "string" ? entry.name.replace(/\s+/g, " ").trim() : "";
      if (!name || name.length > packageLimits.customName) return null;
      if (!Array.isArray(entry.items) || entry.items.length === 0 || entry.items.length > packageLimits.items) return null;
      const items: { productId: string; quantity: number }[] = [];
      for (const rawItem of entry.items) {
        const item = (typeof rawItem === "object" && rawItem !== null ? rawItem : {}) as Record<string, unknown>;
        if (typeof item.productId !== "string" || !uuidPattern.test(item.productId) || !isStoredQuantity(item.quantity)) return null;
        if (items.some((existing) => existing.productId === item.productId)) return null;
        items.push({ productId: item.productId, quantity: item.quantity });
      }
      packages.push({ kind: "custom", name, items, quantity });
    } else {
      return null;
    }
  }
  return packages;
}

/** Prices a requested package from the locked products, or says why it can't be ordered. */
function resolvePackage(request: RequestedPackage, packageById: Map<string, ShopPackage>, products: Map<string, LockedProduct>): ResolvedPackage | { error: string; status: number } {
  const contentOf = (product: LockedProduct, quantity: number): PackageContent => ({
    productId: product.id, name: product.name, quantity, ...unitField(product.sale_unit),
  });
  if (request.kind === "package") {
    const pkg = packageById.get(request.packageId);
    if (!pkg || !pkg.items.length) return { error: "A package in your bag is no longer available.", status: 409 };
    const lines: { product: LockedProduct; quantity: number }[] = [];
    for (const line of pkg.items) {
      const product = products.get(line.productId);
      if (!product || !product.is_active) return { error: `${pkg.name} is no longer available: ${line.name} isn't on sale.`, status: 409 };
      lines.push({ product, quantity: line.quantity });
    }
    let quantities = lines.map((line) => line.quantity);
    let price = pkg.price;
    if (request.budget !== undefined) {
      if (!pkg.allowBudget) return { error: `${pkg.name} can't be scaled to a budget.`, status: 400 };
      const scaled = scaleToBudget(
        lines.map(({ product, quantity }) => ({ price: product.price, quantity, unit: unitField(product.sale_unit).unit, unitStep: product.unit_step })),
        pkg.price,
        request.budget,
      );
      if (!scaled.ok) return { error: `The smallest ${pkg.name} costs ${formatMoney(scaled.minimum, "ETB")}.`, status: 400 };
      quantities = scaled.quantities;
      price = scaled.price;
    }
    return {
      packageId: pkg.id, from: pkg.seller ? "owner" : "mesob", name: pkg.name, image: pkg.image || lines[0].product.image || "", price,
      contents: lines.map(({ product }, index) => contentOf(product, quantities[index])), quantity: request.quantity,
    };
  }
  const lines: { product: LockedProduct; quantity: number }[] = [];
  for (const item of request.items) {
    const product = products.get(item.productId);
    if (!product || !product.is_active) return { error: `A product in "${request.name}" is no longer available.`, status: 409 };
    const sold = { saleUnit: asSaleUnit(product.sale_unit), unitStep: product.unit_step };
    if (!isValidQuantity(item.quantity, sold)) {
      return { error: soldByAmount(sold) ? `Choose ${product.name} in steps of ${formatQuantity(quantityStep(sold), sold.saleUnit)}.` : `Choose a whole number of ${product.name}.`, status: 400 };
    }
    lines.push({ product, quantity: item.quantity });
  }
  return {
    packageId: null, from: "custom", name: request.name, image: lines[0].product.image || "",
    price: itemsTotal(lines.map(({ product, quantity }) => ({ price: product.price, quantity }))),
    contents: lines.map(({ product, quantity }) => contentOf(product, quantity)), quantity: request.quantity,
  };
}

type ServiceRequest = { id: string; date: string; time: string; forSelf: boolean; textRecipient: boolean };

function parseServiceRequest(value: unknown): ServiceRequest | null | "invalid" {
  if (value === undefined || value === null) return null;
  const record = (typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (!isUuid(record.id) || typeof record.date !== "string" || typeof record.time !== "string" || typeof record.forSelf !== "boolean") return "invalid";
  // People always get their own code; someone else's can stay a surprise.
  return { id: record.id, date: record.date, time: record.time, forSelf: record.forSelf, textRecipient: record.forSelf || record.textRecipient !== false };
}

type RequestedItem = {
  productId: string;
  quantity: number;
  options: Record<string, string>;
  /** The price of one, worked out here: the chosen size's own price, or the product's. */
  price?: number;
};

type DeliveryInput = {
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
};

const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === "object" && value !== null && !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string");
}

function parseItems(value: unknown, allowEmpty = false): RequestedItem[] | null {
  if (!Array.isArray(value) || value.length > 50 || (value.length === 0 && !allowEmpty)) return null;
  const items: RequestedItem[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) return null;
    const record = item as Record<string, unknown>;
    if (
      typeof record.productId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(record.productId) ||
      !isStoredQuantity(record.quantity) ||
      record.quantity > 100_000 ||
      !isStringRecord(record.options)
    ) {
      return null;
    }
    items.push({
      productId: record.productId,
      quantity: record.quantity,
      options: record.options,
    });
  }
  return items;
}

function parseDelivery(value: unknown): { delivery: DeliveryInput } | { error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { error: "Add the recipient's delivery details." };
  }
  const record = value as Record<string, unknown>;
  const keys = [
    "recipientName", "phone", "addressLine1", "addressLine2",
    "city", "region", "postalCode", "country",
  ] as const;
  const delivery = {
    ...Object.fromEntries(keys.map((key) => [key, typeof record[key] === "string" ? String(record[key]).trim() : ""])),
    latitude: null,
    longitude: null,
  } as DeliveryInput;
  const errors = validateDelivery(delivery);
  if (hasErrors(errors)) return { error: firstError(errors) };
  delivery.phone = normalizePhone(delivery.phone);
  // The map pin is optional; it is kept only when both coordinates are valid.
  if (record.latitude != null || record.longitude != null) {
    if (!isCoordinate(record.latitude, 90) || !isCoordinate(record.longitude, 180)) {
      return { error: "The map pin isn't valid. Move it or remove it and try again." };
    }
    delivery.latitude = Math.round(record.latitude * 1e6) / 1e6;
    delivery.longitude = Math.round(record.longitude * 1e6) / 1e6;
  }
  return { delivery };
}

const pinOf = ({ latitude, longitude }: DeliveryInput) => (latitude !== null && longitude !== null ? { latitude, longitude } : null);

async function hashGiftPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

export async function GET(request: Request) {
  const access = await requireRoles("admin", "delivery", "customer");
  if (!access.ok) return access.response;
  const { session } = access;
  // An admin whose access doesn't include orders sees only their own, like any customer.
  const isAdmin = canAdmin(session.user, "orders");
  const isDriver = session.user.roles.includes("delivery");
  const filters = [];
  if (isDriver) {
    filters.push(
      `orders.delivery_person_id = $1
       AND orders.payment_status IN ('paid', 'unpaid')
       AND EXISTS (
         SELECT 1 FROM delivery_profiles
          WHERE delivery_profiles.user_id = orders.delivery_person_id
            AND delivery_profiles.active = true
       )`,
    );
  }
  if (session.user.roles.includes("customer")) {
    filters.push("orders.customer_id = $1");
  }
  if (!isAdmin && filters.length === 0) {
    return NextResponse.json({ error: "Your admin access doesn't include this part of Admin." }, { status: 403 });
  }
  // An admin limited to cities sees the orders going there (and their own).
  const cities = isAdmin ? cityLimitOf(session) : null;
  const filter = isAdmin
    ? cities ? `WHERE (${orderInCities("$2")} OR orders.customer_id = $1)` : ""
    : `WHERE (${filters.join(" OR ")})`;
  try {
    await ensureSchema();
    // Cancel unpaid Chapa orders past their 2-hour hold (checked with Chapa first).
    await releaseStalePendingOrders(siteOrigin(request)).catch(() => undefined);
    const orderResult = await getDb().query(
      `SELECT orders.id::text, orders.order_number, orders.status, orders.placed_at,
              orders.payment_status, orders.currency, orders.amount_due::float8 AS amount_due,
              orders.subtotal::float8 AS subtotal, orders.shipping_fee::float8 AS shipping_fee,
              orders.service_charge::float8 AS service_charge, orders.ride_fee::float8 AS ride_fee, orders.keepsake_fee::float8 AS keepsake_fee, orders.spend_percent::float8 AS spend_percent, orders.spend_discount::float8 AS spend_discount,
              orders.extra_shipping_due::float8 AS extra_shipping_due, orders.extra_shipping_paid::float8 AS extra_shipping_paid, orders.extra_shipping_km::float8 AS extra_shipping_km,
              orders.payment_method, orders.payment_fee::float8 AS payment_fee,
              orders.sale_name, orders.sale_percent,
              orders.promo_code, orders.promo_percent, orders.promo_discount::float8 AS promo_discount,
              (SELECT users.display_name FROM app_users users WHERE users.id = orders.dealer_id) AS dealer_name,
              orders.shipping_km::float8 AS shipping_km, orders.exchange_rate::float8 AS exchange_rate,
              to_char(orders.exchange_rate_date, 'YYYY-MM-DD') AS exchange_rate_date, orders.paid_at,
              orders.tracking_number, orders.customer_id::text, users.display_name,
              orders.delivery_person_id::text AS delivery_person_id, orders.delivery_accepted_at,
              profiles.email, profiles.phone_e164,
              COALESCE((
                SELECT auth_identities.provider::text
                  FROM auth_identities
                 WHERE auth_identities.user_id = orders.customer_id
                 ORDER BY CASE WHEN auth_identities.provider = 'google' THEN 0 ELSE 1 END
                 LIMIT 1
              ), 'phone') AS provider,
              deliveries.recipient_name, deliveries.phone AS recipient_phone,
              deliveries.address_line_1, deliveries.address_line_2, deliveries.city,
              deliveries.region, deliveries.postal_code, deliveries.country,
              deliveries.latitude, deliveries.longitude, deliveries.location_confirmed_at,
              gifts.id::text AS gift_id, gifts.recipient_name AS gift_recipient_name,
              gifts.note AS gift_note, gifts.unlock_at AS gift_unlock_at,
              gifts.media_type AS gift_media_type, gifts.media_file_name AS gift_media_name,
              gift_songs.id::text AS gift_song_id, gift_songs.title AS gift_song_title,
              gift_songs.artist AS gift_song_artist, gift_songs.audio_updated_at AS gift_song_version,
              gifts.opened_at AS gift_opened_at, gifts.message_code AS gift_message_code,
              gifts.recipient_notified_at AS gift_recipient_notified_at,
              bookings.service_id::text AS booking_service_id, bookings.service_name, bookings.business_name, bookings.business_phone,
              bookings.service_type, bookings.price::float8 AS service_price, bookings.includes AS service_includes,
              bookings.starts_at AS service_starts_at, bookings.for_self AS service_for_self, bookings.status AS service_status,
              bookings.completed_at AS service_completed_at, bookings.recipient_texted_at AS service_texted_at, bookings.service_code,
              bookings.rating_token AS service_rating_token, bookings.stars AS service_stars
         FROM orders
         JOIN app_users users ON users.id = orders.customer_id
         JOIN customer_profiles profiles ON profiles.user_id = orders.customer_id
         LEFT JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         LEFT JOIN gifts ON gifts.order_id = orders.id
         LEFT JOIN service_bookings bookings ON bookings.order_id = orders.id
         LEFT JOIN music_cards gift_songs ON gift_songs.id = gifts.music_card_id
         ${filter}
        ORDER BY orders.placed_at DESC`,
      isAdmin ? cities ? [session.user.id, cities] : [] : [session.user.id],
    );
    if (orderResult.rows.length === 0) return NextResponse.json([]);

    const orderIds = orderResult.rows.map((row) => row.id);
    const itemResult = await getDb().query(
      `SELECT order_id::text, product_id::text AS id, product_name AS name,
              unit_price::float8 AS price, quantity::float8 AS quantity, sale_unit, image_reference AS image, package_contents, is_service,
              selected_options AS options
         FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY created_at`,
      [orderIds],
    );
    const itemsByOrder = new Map<string, ShopOrder["items"]>();
    for (const item of itemResult.rows) {
      const current = itemsByOrder.get(item.order_id) || [];
      current.push({
        id: item.id || "",
        name: item.name,
        price: Number(item.price),
        quantity: Number(item.quantity),
        ...unitField(item.sale_unit),
        ...(item.is_service ? { isService: true } : {}),
        ...(Array.isArray(item.package_contents) ? { contents: item.package_contents as PackageContent[] } : {}),
        image: item.image,
        options: item.options,
      });
      itemsByOrder.set(item.order_id, current);
    }
    const giftIds = orderResult.rows.map((row) => row.gift_id).filter(Boolean);
    const repliesByGift = new Map<string, GiftReply[]>();
    if (giftIds.length) {
      const replyResult = await getDb().query(
        `SELECT id::text, gift_id::text, media_type, note, created_at, seen_at
           FROM gift_replies WHERE gift_id = ANY($1::uuid[]) ORDER BY created_at`,
        [giftIds],
      );
      for (const reply of replyResult.rows) {
        const current = repliesByGift.get(reply.gift_id) || [];
        current.push({
          id: reply.id,
          mediaType: reply.media_type,
          note: reply.note,
          createdAt: new Date(reply.created_at).toISOString(),
          seen: Boolean(reply.seen_at),
        });
        repliesByGift.set(reply.gift_id, current);
      }
      // A written thank-you is read as soon as the sender sees it here (recordings
      // count as seen when played). This answer still shows them as new.
      if (!isAdmin) {
        await getDb().query(
          "UPDATE gift_replies SET seen_at = now() WHERE gift_id = ANY($1::uuid[]) AND media_type IS NULL AND seen_at IS NULL",
          [giftIds],
        ).catch(() => undefined);
      }
    }
    // The customer's own orders: the shop owners and service owner in each, to rate or report.
    const ownOrderIds = orderResult.rows.filter((row) => row.customer_id === session.user.id).map((row) => row.id);
    const sellersByOrder = await sellersForOrders(ownOrderIds, session.user.id);
    const orders: ShopOrder[] = orderResult.rows.map((row) => ({
      ...(sellersByOrder.has(row.id) ? { sellers: sellersByOrder.get(row.id) } : {}),
      id: row.id,
      orderNumber: row.order_number,
      placedAt: new Date(row.placed_at).toISOString(),
      customer: {
        id: row.customer_id,
        name: row.display_name,
        ...(row.email ? { email: row.email } : {}),
        ...(row.phone_e164 ? { phone: row.phone_e164 } : {}),
        provider: row.provider,
      },
      ...(row.recipient_name ? {
        delivery: {
          recipientName: row.recipient_name,
          phone: row.recipient_phone,
          addressLine1: row.address_line_1,
          addressLine2: row.address_line_2 || "",
          city: row.city,
          region: row.region,
          postalCode: row.postal_code,
          country: row.country,
          ...(row.latitude != null && row.longitude != null
            ? { latitude: Number(row.latitude), longitude: Number(row.longitude) }
            : {}),
          ...(row.location_confirmed_at ? { locationConfirmedAt: new Date(row.location_confirmed_at).toISOString() } : {}),
        },
      } : {}),
      ...(row.gift_id ? { giftId: row.gift_id } : {}),
      ...(row.gift_opened_at ? { giftOpenedAt: new Date(row.gift_opened_at).toISOString() } : {}),
      ...(row.gift_message_code ? { giftMessageCode: formatGiftCode(row.gift_message_code) } : {}),
      ...(row.gift_recipient_notified_at ? { giftRecipientNotifiedAt: new Date(row.gift_recipient_notified_at).toISOString() } : {}),
      ...(row.gift_id && repliesByGift.has(row.gift_id) ? { giftReplyCount: repliesByGift.get(row.gift_id)!.length } : {}),
      ...(row.gift_id && session.user.roles.includes("customer") ? {
        gift: {
          id: row.gift_id,
          recipient: row.gift_recipient_name,
          note: row.gift_note,
          unlockAt: new Date(row.gift_unlock_at).toISOString(),
          mediaType: row.gift_media_type || null,
          mediaName: row.gift_media_name || "",
          ...(row.gift_song_id ? {
            song: {
              id: row.gift_song_id,
              title: row.gift_song_title,
              artist: row.gift_song_artist || "",
              audioVersion: new Date(row.gift_song_version).getTime(),
            },
          } : {}),
          replies: repliesByGift.get(row.gift_id) || [],
        },
      } : {}),
      ...(row.service_name ? {
        service: {
          serviceId: row.booking_service_id,
          name: row.service_name,
          businessName: row.business_name,
          businessPhone: row.business_phone,
          serviceType: row.service_type,
          price: Number(row.service_price),
          includes: row.service_includes,
          startsAt: new Date(row.service_starts_at).toISOString(),
          forSelf: row.service_for_self,
          status: row.service_status,
          ...(row.service_completed_at ? { completedAt: new Date(row.service_completed_at).toISOString() } : {}),
          ...(row.service_texted_at ? { recipientTextedAt: new Date(row.service_texted_at).toISOString() } : {}),
          // The code shows who may use the service, so the delivery person doesn't see it.
          ...(isAdmin || row.customer_id === session.user.id ? { code: formatGiftCode(row.service_code) } : {}),
          ...(row.service_stars ? { stars: row.service_stars } : {}),
          // Only the person who had the service rates it; for a gift that link is in their SMS.
          ...(row.service_for_self && row.customer_id === session.user.id && row.service_rating_token
            ? { ratingLink: ratingPath(row.service_code, row.service_rating_token) } : {}),
        },
      } : {}),
      ...(row.delivery_person_id ? { deliveryPersonId: row.delivery_person_id } : {}),
      ...(row.delivery_accepted_at ? { deliveryAcceptedAt: new Date(row.delivery_accepted_at).toISOString() } : {}),
      items: itemsByOrder.get(row.id) || [],
      status: `${row.status[0].toUpperCase()}${row.status.slice(1)}` as ShopOrder["status"],
      trackingNumber: row.tracking_number || "",
      paymentStatus: row.payment_status,
      currency: row.currency === "USD" ? "USD" : "ETB",
      amountDue: Number(row.amount_due ?? row.subtotal),
      ...(Number(row.shipping_fee) > 0 ? { shippingFee: Number(row.shipping_fee) } : {}),
      ...(Number(row.service_charge) > 0 ? { serviceCharge: Number(row.service_charge) } : {}),
      ...(row.payment_method ? { paymentMethod: row.payment_method } : {}),
      ...(Number(row.payment_fee) > 0 ? { paymentFee: Number(row.payment_fee) } : {}),
      ...(row.sale_name && row.sale_percent ? { sale: { name: row.sale_name, percent: Number(row.sale_percent) } } : {}),
      ...(row.promo_code && Number(row.promo_discount) > 0 ? { promo: { code: row.promo_code, percent: Number(row.promo_percent), discount: Number(row.promo_discount) } } : {}),
      // Only the admin sees which dealer brought the order.
      ...(isAdmin && row.dealer_name ? { dealer: row.dealer_name } : {}),
      ...(row.shipping_km != null ? { shippingKm: Number(row.shipping_km) } : {}),
      ...(row.exchange_rate ? { exchangeRate: Number(row.exchange_rate) } : {}),
      ...(row.exchange_rate_date ? { exchangeRateDate: row.exchange_rate_date } : {}),
      ...(row.paid_at ? { paidAt: new Date(row.paid_at).toISOString() } : {}),
      ...(Number(row.ride_fee) > 0 ? { rideFee: Number(row.ride_fee) } : {}),
      ...(Number(row.keepsake_fee) > 0 ? { keepsakeFee: Number(row.keepsake_fee) } : {}),
      ...(Number(row.spend_discount) > 0 ? { spendDiscount: { percent: Number(row.spend_percent), discount: Number(row.spend_discount) } } : {}),
      ...(Number(row.extra_shipping_due) > 0 ? { extraShippingDue: Number(row.extra_shipping_due) } : {}),
      ...(Number(row.extra_shipping_paid) > 0 ? { extraShippingPaid: Number(row.extra_shipping_paid) } : {}),
      ...(row.extra_shipping_km != null ? { extraShippingKm: Number(row.extra_shipping_km) } : {}),
    }));
    // Rides to booked services.
    const rides = await loadOrderRides(orders.filter((order) => order.service).map((order) => order.id));
    for (const order of orders) {
      const ride = rides.get(order.id);
      if (ride) order.ride = ride;
    }
    return NextResponse.json(orders);
  } catch {
    return NextResponse.json({ error: "Orders could not be loaded." }, { status: 500 });
  }
}

/** With a service, only the products its owner offers with it go in the same order. */
function offeredOnly(service: { name: string; productIds: string[] }, items: RequestedItem[], packages: unknown[]): string {
  if (packages.length || items.some((item) => !service.productIds.includes(item.productId))) {
    return `Only the gifts offered with ${service.name} can be in the same order. Remove the others from your bag, or order them on their own.`;
  }
  return "";
}

export async function POST(request: Request) {
  const access = await requireRoles("customer");
  if (!access.ok) return access.response;
  const { session } = access;
  if (!session.user.phoneVerified) {
    return NextResponse.json(
      { error: "Sign in with a verified customer account before placing an order." },
      { status: 403 },
    );
  }

  let body: OrderRequest;
  try {
    body = (await request.json()) as OrderRequest;
  } catch {
    return NextResponse.json({ error: "Order details must be valid JSON." }, { status: 400 });
  }
  const packageRequests = parsePackages(body.packages);
  const serviceRequest = parseServiceRequest(body.service);
  if (serviceRequest === "invalid") return NextResponse.json({ error: "Choose the service again." }, { status: 400 });
  // A ride comes only with a booked service.
  const rideInput = body.ride && typeof body.ride === "object" ? body.ride as Record<string, unknown> : null;
  if (rideInput && (!serviceRequest || !isRideClass(rideInput.class))) {
    return NextResponse.json({ error: "A ride goes with a booked service. Choose the ride again." }, { status: 400 });
  }
  // A service can be booked on its own: products with it are the customer's choice.
  const items = parseItems(body.items ?? [], Boolean(packageRequests?.length) || Boolean(serviceRequest));
  if (!items || !packageRequests || (!items.length && !packageRequests.length && !serviceRequest)) {
    return NextResponse.json({ error: "Your bag is empty or contains an invalid item." }, { status: 400 });
  }
  let deliveryDetails = body.delivery;
  if (serviceRequest) {
    let service;
    try {
      await ensureSchema();
      service = await loadBookableService(serviceRequest.id);
    } catch {
      return NextResponse.json({ error: "Your order couldn't be saved. Please try again in a moment." }, { status: 500 });
    }
    if (!service) return NextResponse.json({ error: "This service is no longer available." }, { status: 409 });
    const misfit = offeredOnly(service, items, packageRequests);
    if (misfit) return NextResponse.json({ error: misfit }, { status: 409 });
    // Any products are brought to the service; the customer only says who it's for.
    const person = (typeof body.delivery === "object" && body.delivery !== null ? body.delivery : {}) as Record<string, unknown>;
    deliveryDetails = {
      recipientName: person.recipientName, phone: person.phone,
      addressLine1: service.addressLine1, addressLine2: "", city: service.city, region: service.region,
      postalCode: "", country: "Ethiopia", latitude: service.latitude, longitude: service.longitude,
    };
  }
  const parsedDelivery = parseDelivery(deliveryDetails);
  if ("error" in parsedDelivery) {
    return NextResponse.json({ error: parsedDelivery.error }, { status: 400 });
  }
  const { delivery } = parsedDelivery;
  const pricing = await pricingFor(request.headers);
  if (!serviceRequest) {
    try {
      await ensureSchema();
      // Customers abroad may send anywhere in Ethiopia; customers here, to the delivery cities.
      const place = checkOrderPlace(await loadDeliveryCities(), delivery.city, pinOf(delivery), Boolean(pricing.country && pricing.country !== "ET"));
      if ("error" in place) return NextResponse.json({ error: place.error }, { status: 400 });
      if (place.city) delivery.city = place.city.name;
      delivery.country = "Ethiopia";
    } catch {
      return NextResponse.json({ error: "Your order couldn't be saved. Please try again in a moment." }, { status: 500 });
    }
  }
  const gift = body.gift === undefined || body.gift === null ? null : body.gift;
  if (gift !== null && !isGiftRecord(gift)) {
    return NextResponse.json({ error: "The attached gift message is incomplete." }, { status: 400 });
  }
  // Products bought for themselves: nobody else is texted, and a gift message makes no sense.
  // (A service booked for themselves says so in body.service.)
  const forSelf = !serviceRequest && body.forSelf === true;
  if (forSelf && gift) {
    return NextResponse.json({ error: "A gift message goes with a gift for someone else. Remove it, or choose “A gift for someone”." }, { status: 400 });
  }
  const notifyRecipient = body.notifyRecipient !== false;
  if (gift && gift.mediaData.length > Math.ceil(limits.giftMediaBytes * 1.37) + 200) {
    return NextResponse.json({ error: "The attached video or audio is larger than 2 MB." }, { status: 413 });
  }
  if (gift) {
    const giftErrors = validateGiftMessage({
      note: gift.note,
      unlockAt: gift.unlockAt,
      requireMedia: false,
    });
    if (hasErrors(giftErrors)) {
      return NextResponse.json({ error: firstError(giftErrors) }, { status: 400 });
    }
    gift.note = gift.note.trim();
    gift.mediaName = gift.mediaName.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 120) || "gift-message";
    if (gift.songId !== undefined && !/^[0-9a-f-]{36}$/i.test(gift.songId)) {
      return NextResponse.json({ error: "The chosen song is no longer available." }, { status: 400 });
    }
  }
  // A gift carries a recording, a song, or both.
  const giftHasMedia = Boolean(gift?.mediaData);
  if (gift && !giftHasMedia && !gift.songId) {
    return NextResponse.json({ error: "Add a video or voice note, or choose a song." }, { status: 400 });
  }
  const giftContentType = giftHasMedia ? gift?.mediaData.match(/^data:((?:video|audio)\/[a-z0-9.+-]+);base64,/i)?.[1] : undefined;
  if (gift && giftHasMedia && (!gift.mediaType || !giftContentType?.toLowerCase().startsWith(`${gift.mediaType}/`))) {
    return NextResponse.json({ error: "The attached gift media format is invalid." }, { status: 400 });
  }

  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(item.productId, roundQuantity((quantities.get(item.productId) || 0) + item.quantity));
  }
  await ensureSchema();
  const origin = siteOrigin(request);
  // Free up stock held by orders that were never paid (checked with Chapa first).
  void releaseStalePendingOrders(origin).catch(() => undefined);
  // In Ethiopia Payo, or Chapa with its fee; abroad Chapa. Nothing connected: placed unpaid.
  const payment = await paymentOptions(pricing);
  if (body.paymentMethod !== undefined && (!isPaymentMethod(body.paymentMethod) || !payment.methods.includes(body.paymentMethod))) {
    return NextResponse.json({ error: "This way of paying isn't available. Choose another one and try again." }, { status: 400 });
  }
  const method = isPaymentMethod(body.paymentMethod) ? body.paymentMethod : payment.methods[0] ?? null;
  const payOnline = method !== null;
  const byChapa = method === "chapa";
  // Only a service: nothing to bring, so no shipping.
  const serviceOnly = Boolean(serviceRequest) && !items.length && !packageRequests.length;
  // The fee is worked out below, once the bag's products (their sizes and shops) are read.
  let shippingRates: ShippingRates | null = null;
  try {
    if (!serviceOnly) shippingRates = await loadShippingRates();
  } catch {
    return NextResponse.json({ error: "Your order couldn't be saved. Please try again in a moment." }, { status: 500 });
  }
  const client = await getDb().connect();
  let orderId = "";
  let giftId: string | undefined;
  let giftCode: string | undefined;
  let orderNumber = "";
  let totalEtb = 0;
  let feeEtb = 0;
  try {
    await client.query("BEGIN");
    // Mesob's holiday sale and the shop owners' own take their percent off what they cover.
    const sale = await loadActiveSale(client);
    // Admin packages in the bag, and every product they or the customer's own packages hold.
    const wantedPackages = [...new Set(packageRequests.flatMap((request) => (request.kind === "package" ? [request.packageId] : [])))];
    const packageById = new Map((wantedPackages.length ? await loadPackages(client, { ids: wantedPackages, sale }) : []).map((pkg) => [pkg.id, pkg]));
    const lockIds = new Set(quantities.keys());
    for (const request of packageRequests) {
      const ids = request.kind === "package" ? (packageById.get(request.packageId)?.items || []).map((item) => item.productId) : request.items.map((item) => item.productId);
      ids.forEach((id) => lockIds.add(id));
    }
    const productResult = await client.query(
      `SELECT products.id::text, products.category_id::text, products.owner_id::text, products.name, products.price::float8 AS price,
              products.stock_quantity::float8 AS stock_quantity, products.is_active,
              products.sale_unit, products.unit_step::float8 AS unit_step, products.parcel,
              (SELECT json_build_object('latitude', cities.latitude, 'longitude', cities.longitude)
                 FROM shop_owner_profiles shops JOIN delivery_cities cities ON cities.id = shops.city_id
                WHERE shops.user_id = products.owner_id) AS origin,
              (SELECT image_url FROM product_images
                WHERE product_id = products.id AND color_option_id IS NULL
                ORDER BY is_primary DESC, position LIMIT 1) AS image
         FROM products
        WHERE products.id = ANY($1::uuid[])
        FOR UPDATE`,
      [[...lockIds]],
    );
    // Read again now: it may have been changed or hidden a moment ago.
    const service = serviceRequest ? await loadBookableService(serviceRequest.id, client) : null;
    if (serviceRequest) {
      const problem = !service || service.latitude !== delivery.latitude || service.longitude !== delivery.longitude
        ? "This service is no longer available."
        : checkBookingTime(service, serviceRequest.date, serviceRequest.time) || offeredOnly(service, items, packageRequests);
      if (problem) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: problem }, { status: 409 });
      }
    }
    const products = new Map(productResult.rows.map((product) => [product.id, putOnSale(product as LockedProduct, percentOff(sale, product.id, product.category_id))]));
    // Price each package; its contents count against stock like any other item.
    const packages: ResolvedPackage[] = [];
    for (const request of packageRequests) {
      const resolved = resolvePackage(request, packageById, products);
      if ("error" in resolved) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: resolved.error }, { status: resolved.status });
      }
      packages.push(resolved);
      for (const content of resolved.contents) {
        quantities.set(content.productId, roundQuantity((quantities.get(content.productId) || 0) + content.quantity * resolved.quantity));
      }
    }
    for (const [productId, quantity] of quantities) {
      const product = products.get(productId);
      if (!product || !product.is_active) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "A gift in your bag is no longer available." }, { status: 409 });
      }
      if (quantity > product.stock_quantity + 1e-9) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: product.stock_quantity <= 0
            ? `${product.name} has sold out.`
            : `Only ${formatQuantity(product.stock_quantity, product.sale_unit)} ${product.name} remain in stock.` },
          { status: 409 },
        );
      }
    }
    // Delivery: each thing's size priced from where it is sold; the order pays the highest.
    const toBring: ShippingItem[] = [...quantities.keys()].flatMap((id) => {
      const product = products.get(id);
      return product ? [{ parcel: isParcelSize(product.parcel) ? product.parcel : "small", from: product.origin }] : [];
    });
    const shipping = shippingRates ? quoteShipping(shippingRates, pinOf(delivery), toBring) : { fee: 0, km: null };
    if (!shipping) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Pin the delivery spot on the map so we can work out the shipping fee." }, { status: 400 });
    }
    // Never charge a fee the customer didn't see (an admin may have just changed it).
    if (shipping.fee !== (body.shippingFee ?? 0)) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: `The shipping fee is now ${formatMoney(shipping.fee, "ETB")}. Check the new total and try again.` },
        { status: 409 },
      );
    }

    // Per product and size, how many are wanted, for sizes that count their own stock.
    const sizeNeeds = new Map<string, number>();
    for (const item of items) {
      const product = products.get(item.productId);
      if (!product) continue;
      // Whole pieces, or multiples of the product's kg step (e.g. 0.5 kg).
      const sold = { saleUnit: product.sale_unit, unitStep: product.unit_step };
      if (!isValidQuantity(item.quantity, sold)) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: soldByAmount(sold)
            ? `Choose ${product.name} in steps of ${formatQuantity(quantityStep(sold), sold.saleUnit)}.`
            : `Choose a whole number of ${product.name}.` },
          { status: 400 },
        );
      }
      if (item.options.Color) {
        const color = await client.query(
          "SELECT 1 FROM product_color_options WHERE product_id = $1 AND name = $2",
          [item.productId, item.options.Color],
        );
        if (!color.rowCount) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: `${product.name} color selection is unavailable.` }, { status: 400 });
        }
      }
      if (item.options.Size) {
        const size = await client.query<{ price: number | null; stock: number | null }>(
          // A shop owner's choice price has Mesob's percent on it, like the product's price.
          `SELECT round(options.price * CASE WHEN products.owner_id IS NULL THEN 1 ELSE ${SHOP_MARKUP_SQL} END, 2)::float8 AS price, options.stock::float8 AS stock
             FROM product_size_options options JOIN products ON products.id = options.product_id
            WHERE options.product_id = $1 AND options.name = $2 FOR UPDATE OF options`,
          [item.productId, item.options.Size],
        );
        if (!size.rowCount) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: `${product.name} size selection is unavailable.` }, { status: 400 });
        }
        const own = size.rows[0].price;
        if (own !== null) item.price = choicePrice(own, Number(product.price), product.regularPrice);
        // A size counting its own stock (shoes 41, shirt M…): every line of that size together.
        const sizeStock = size.rows[0].stock;
        if (sizeStock !== null) {
          const key = `${item.productId}\u0000${item.options.Size}`;
          const wanted = roundQuantity((sizeNeeds.get(key) ?? 0) + item.quantity);
          if (wanted > sizeStock + 1e-9) {
            await client.query("ROLLBACK");
            return NextResponse.json({ error: sizeStock <= 0
              ? `${product.name} in ${item.options.Size} has sold out.`
              : `Only ${formatQuantity(sizeStock, product.sale_unit)} ${product.name} in ${item.options.Size} remain in stock.` }, { status: 409 });
          }
          sizeNeeds.set(key, wanted);
        }
      }
      item.price ??= Number(product.price);
    }

    const subtotalSum = items.reduce((sum, item) => {
      const product = products.get(item.productId);
      return sum + (product ? lineTotal(item.price ?? Number(product.price), item.quantity) : 0);
    }, 0);
    const packagesSum = packages.reduce((sum, pkg) => sum + lineTotal(pkg.price, pkg.quantity), 0);
    const subtotal = Math.round((subtotalSum + packagesSum + (service?.price ?? 0)) * 100) / 100;
    // Never charge prices the customer didn't see (a sale may have just started or ended).
    if (typeof body.subtotal === "number" && Math.abs(body.subtotal - subtotal) > 0.004) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "The prices in your bag have changed. Check the new total and try again." }, { status: 409 });
    }
    // Mesob's service charge: worked out once from the bag's products and packages added up
    // (product bands), plus the booked service's own charge on its price (service bands).
    const chargeBase = Math.round((subtotalSum + packagesSum) * 100) / 100;
    // Mesob earns through its percent on owners' prices now; no separate charge on the bag.
    const serviceCharge = 0;
    if (typeof body.serviceCharge === "number" && Math.abs(body.serviceCharge - serviceCharge) > 0.004) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `Mesob's service charge is now ${formatMoney(serviceCharge, "ETB")}. Check the new total and try again.` }, { status: 409 });
    }
    // The order names Mesob's sale when something in it was on that sale.
    const bought: ({ id: string; regularPrice?: number } | undefined)[] = [
      ...[...items, ...packageRequests.flatMap((request) => (request.kind === "custom" ? request.items : []))].map((item) => products.get(item.productId)),
      ...wantedPackages.map((id) => packageById.get(id)),
    ];
    const orderSale = bought.some((item) => item?.regularPrice && !sale.owned.has(item.id)) ? sale.mesob : null;
    // Whose each thing in the bag is: a shop owner's products and packages, the service owner's
    // service, and Mesob's (custom mixes count as Mesob's). A promo code is worked out on these.
    const ownerOf = (id: string) => products.get(id)?.owner_id ?? null;
    const lines: BagLine[] = [
      ...items.map((item) => {
        const product = products.get(item.productId);
        const owner = ownerOf(item.productId);
        return { ownerKind: owner ? "shop" as const : null, owner, amount: product ? lineTotal(item.price ?? Number(product.price), item.quantity) : 0 };
      }),
      ...packages.map((pkg) => {
        const owner = pkg.from === "owner" ? ownerOf(pkg.contents[0]?.productId ?? "") : null;
        return { ownerKind: owner ? "shop" as const : null, owner, amount: lineTotal(pkg.price, pkg.quantity) };
      }),
      ...(service ? [{ ownerKind: "service" as const, owner: service.ownerId, amount: service.price }] : []),
    ];
    const codes = await resolveOrderCodes(client, body, lines, session.user.id);
    if ("error" in codes) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: codes.error }, { status: 400 });
    }
    const discount = codes.discount;
    if (typeof body.promoDiscount === "number" ? Math.abs(body.promoDiscount - discount) > 0.004 : discount > 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: discount > 0
        ? `The promo code now takes ${formatMoney(discount, "ETB")} off. Check the new total and try again.`
        : "The promo code no longer gives a discount. Check the new total and try again." }, { status: 409 });
    }
    // The spend discount: spend enough and Mesob takes a percent off, after any promo code.
    const spendSettings = await loadSpendDiscount(client);
    const spendBase = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
    const spendStep = spendStepFor(spendBase, spendSettings);
    const spendOff = spendDiscountFor(spendBase, spendSettings);
    if (typeof body.spendDiscount === "number" ? Math.abs(body.spendDiscount - spendOff) > 0.004 : spendOff > 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: spendOff > 0
        ? `Your spend discount is now ${formatMoney(spendOff, "ETB")}. Check the new total and try again.`
        : "The spend discount no longer applies to this order. Check the new total and try again." }, { status: 409 });
    }
    // The ride's fare, at today's price for its class.
    const rideOffer = rideInput ? (await loadRideOffers(client)).find((offer) => offer.class === rideInput.class) : undefined;
    if (rideInput && !rideOffer) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `${isRideClass(rideInput.class) ? rideClassNames[rideInput.class] : "That"} rides aren't offered right now. Choose another, or none.` }, { status: 409 });
    }
    const roundTrip = rideInput?.roundTrip === true;
    const rideFee = rideOffer ? rideFare(rideOffer.fare, roundTrip) : 0;
    if (rideInput && typeof rideInput.fare === "number" && Math.abs(rideInput.fare - rideFee) > 0.004) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `The ride now costs ${formatMoney(rideFee, "ETB")}. Check the new total and try again.` }, { status: 409 });
    }
    // A gift with a message: Mesob sets its QR code in epoxy for the recipient, charged by the order's price.
    const keepsakeCharge = gift ? keepsakeFee(subtotal, await loadKeepsakeTiers(client)) : 0;
    if (typeof body.keepsakeFee === "number" && Math.abs(body.keepsakeFee - keepsakeCharge) > 0.004) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `The QR keepsake now costs ${formatMoney(keepsakeCharge, "ETB")}. Check the new total and try again.` }, { status: 409 });
    }
    feeEtb = paymentFee(Math.round((subtotal - discount - spendOff + serviceCharge + shipping.fee + rideFee + keepsakeCharge) * 100) / 100, method, payment.local, payment.chapaFeePercent);
    if (typeof body.paymentFee === "number" && Math.abs(body.paymentFee - feeEtb) > 0.004) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `Chapa's fee is now ${formatMoney(feeEtb, "ETB")}. Check the new total and try again.` }, { status: 409 });
    }
    totalEtb = Math.round((subtotal - discount - spendOff + serviceCharge + shipping.fee + rideFee + keepsakeCharge + feeEtb) * 100) / 100;
    if (payOnline && convertFromEtb(totalEtb, byChapa ? pricing : { currency: "ETB", etbPerUsd: null }) < chapaMinimum) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `The smallest online payment is ${formatMoney(chapaMinimum, pricing.currency)}. Add another gift and try again.` }, { status: 400 });
    }
    orderId = randomUUID();
    giftId = gift ? randomUUID() : undefined;
    orderNumber = `MB-${Date.now().toString().slice(-8)}-${randomBytes(2).toString("hex").toUpperCase()}`;
    // A gift without a gift message: its own code for the recipient's "confirm the location" link.
    let recipientCode: string | null = null;
    for (let attempt = 0; attempt < 5 && !forSelf && !gift && !serviceRequest && !recipientCode; attempt += 1) {
      const candidate = newGiftCode();
      const taken = await client.query("SELECT 1 FROM gifts WHERE message_code = $1 UNION ALL SELECT 1 FROM orders WHERE recipient_code = $1", [candidate]);
      if (!taken.rowCount) recipientCode = candidate;
    }
    await client.query(
      `INSERT INTO orders (id, customer_id, order_number, status, subtotal, currency, amount_due,
                           exchange_rate, exchange_rate_date, buyer_country, payment_status, shipping_fee, shipping_km,
                           sale_name, sale_percent, service_charge, payment_method, payment_fee,
                           promo_code_id, promo_code, promo_percent, promo_discount, promo_owner_kind, promo_owner_id, dealer_id, ride_fee, keepsake_fee,
                           for_self, recipient_code, notify_recipient, spend_percent, spend_discount)
       VALUES ($1, $2, $3, 'placed', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31)`,
      [
        orderId, session.user.id, orderNumber, subtotal,
        byChapa ? pricing.currency : "ETB",
        byChapa ? convertFromEtb(totalEtb, pricing) : totalEtb,
        byChapa ? pricing.etbPerUsd : null,
        byChapa ? pricing.rateDate : null,
        pricing.country,
        payOnline ? "pending" : "unpaid",
        shipping.fee, shipping.km,
        orderSale?.name ?? null, orderSale?.percent ?? null, serviceCharge, method, feeEtb,
        codes.promo?.id ?? null, codes.promo?.code ?? null, codes.promo?.percent ?? null, discount,
        codes.promo?.kind ?? null, codes.promo?.ownerUserId ?? null, codes.dealer?.userId ?? null, rideFee, keepsakeCharge,
        forSelf || Boolean(serviceRequest?.forSelf), recipientCode, notifyRecipient,
        spendOff > 0 ? spendStep?.percent ?? null : null, spendOff,
      ],
    );
    await client.query(
      `INSERT INTO order_deliveries
         (order_id, recipient_name, phone, address_line_1, address_line_2, city, region, postal_code, country,
          latitude, longitude)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        orderId, delivery.recipientName, delivery.phone, delivery.addressLine1,
        delivery.addressLine2, delivery.city, delivery.region, delivery.postalCode,
        delivery.country, delivery.latitude, delivery.longitude,
      ],
    );
    const pictures = await client.query<{ product_id: string; name: string; image_url: string }>(
      `SELECT colors.product_id::text, colors.name, images.image_url
         FROM product_color_options colors JOIN product_images images ON images.color_option_id = colors.id AND images.is_primary
        WHERE colors.product_id = ANY($1::uuid[]) AND images.image_url IS NOT NULL`,
      [items.map((item) => item.productId)],
    );
    const colorPictures = new Map(pictures.rows.map((row) => [`${row.product_id} ${row.name}`, row.image_url]));
    for (const item of items) {
      const product = products.get(item.productId);
      if (!product) continue;
      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, product_name, unit_price, quantity, image_reference, selected_options, sale_unit)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          orderId, item.productId, product.name, item.price ?? product.price, item.quantity,
          // The picture of the colour they chose, so whoever packs it takes the right one.
          colorPictures.get(`${item.productId} ${item.options.Color}`) || product.image || "", JSON.stringify(item.options), asSaleUnit(product.sale_unit),
        ],
      );
    }
    if (service && serviceRequest) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, image_reference, selected_options, sale_unit, is_service)
         VALUES ($1, NULL, $2, $3, 1, $4, '{}', 'piece', true)`,
        [orderId, service.name, service.price, service.images[0] || ""],
      );
      await addBooking(client, orderId, service, {
        startsAt: ethiopiaTime(serviceRequest.date, serviceRequest.time),
        forSelf: serviceRequest.forSelf, textRecipient: serviceRequest.textRecipient,
      });
      if (rideOffer) await addRide(client, orderId, rideOffer, roundTrip);
    }
    // A package is one line priced per package, with its contents listed.
    for (const pkg of packages) {
      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, product_name, unit_price, quantity, image_reference, selected_options, sale_unit, package_id, package_contents)
         VALUES ($1, NULL, $2, $3, $4, $5, '{}', 'piece', $6, $7)`,
        [orderId, pkg.name, pkg.price, pkg.quantity, pkg.image, pkg.packageId, JSON.stringify(pkg.contents)],
      );
    }
    for (const [productId, quantity] of quantities) {
      await client.query(
        "UPDATE products SET stock_quantity = stock_quantity - $2 WHERE id = $1",
        [productId, quantity],
      );
    }
    for (const [key, quantity] of sizeNeeds) {
      const [productId, size] = key.split("\u0000");
      await client.query("UPDATE product_size_options SET stock = stock - $3 WHERE product_id = $1 AND name = $2 AND stock IS NOT NULL", [productId, size, quantity]);
    }
    // What each shop owner earns from it (their products, on their own or in packages).
    const sold = soldProducts(items, packages, products);
    await recordShopSales(client, orderId, sold, 0);
    // The dealer's share: of Mesob's charge, of Mesob's own products, and of each owner's items.
    if (codes.dealer) {
      const shopOwners = [...sold].flatMap(([productId, { amount }]) => {
        const owner = ownerOf(productId);
        return owner ? [{ kind: "shop" as const, id: owner, amount }] : [];
      });
      const ownersAmount = shopOwners.reduce((sum, owner) => sum + owner.amount, 0);
      const mesobProducts = Math.max(0, chargeBase - ownersAmount);
      await recordDealerEarnings(client, {
        orderId, dealerId: codes.dealer.userId, serviceCharge, promo: codes.promo,
        mesobAmount: codes.promo?.kind === "mesob" ? mesobProducts - percentOf(mesobProducts, codes.promo.percent) : mesobProducts,
        owners: [...shopOwners, ...(service ? [{ kind: "service" as const, id: service.ownerId, amount: service.ownerShare }] : [])],
      });
    }
    if (gift && giftId) {
      // The gift opens with its gift code now; the old password column gets an unguessable value.
      const passwordHash = await hashGiftPassword(randomBytes(24).toString("base64url"));
      const mediaBase64 = giftHasMedia ? gift.mediaData.split(",", 2)[1] || "" : "";
      const mediaSize = giftHasMedia ? Buffer.from(mediaBase64, "base64").length : 0;
      if (giftHasMedia && (!mediaSize || mediaSize > limits.giftMediaBytes)) throw new Error("Attached media data is invalid.");
      // With Cloudflare R2 set up, the recording goes there (private) and only its key stays here.
      const mediaKey = giftHasMedia && storageEnabled() && giftContentType
        ? await putFile("private", newKey("gifts", giftContentType), Buffer.from(mediaBase64, "base64"), giftContentType)
        : null;
      if (gift.songId) {
        const song = await client.query("SELECT 1 FROM music_cards WHERE id = $1 AND is_active", [gift.songId]);
        if (!song.rowCount) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "The chosen song is no longer available. Choose another one." }, { status: 409 });
        }
      }
      // A fresh code is checked first; 32^8 codes make a clash very unlikely.
      for (let attempt = 0; attempt < 5 && !giftCode; attempt += 1) {
        const candidate = newGiftCode();
        const taken = await client.query("SELECT 1 FROM gifts WHERE message_code = $1 UNION ALL SELECT 1 FROM orders WHERE recipient_code = $1", [candidate]);
        if (!taken.rowCount) giftCode = candidate;
      }
      if (!giftCode) throw new Error("Could not create a gift message code.");
      await client.query(
        `INSERT INTO gifts
           (id, order_id, recipient_name, note, password_hash, unlock_at, media_type, media_content_type,
            media_file_name, media_storage_key, media_data_base64, media_size_bytes, message_code, notify_recipient,
            music_card_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          giftId, orderId, delivery.recipientName, gift.note, passwordHash, gift.unlockAt,
          giftHasMedia ? gift.mediaType : null, giftHasMedia ? giftContentType : null,
          giftHasMedia ? gift.mediaName : null, giftHasMedia ? mediaKey ?? `postgres:${giftId}` : null,
          giftHasMedia && !mediaKey ? mediaBase64 : null, giftHasMedia ? mediaSize : null,
          giftCode, gift.notifyRecipient !== false, gift.songId || null,
        ],
      );
    }
    // Without online payment the admin hears about the order now; with Chapa,
    // once it is paid.
    if (!payOnline) await addOrderPlacedNotification(client, orderId, false);
    await client.query("COMMIT");
  } catch (orderError) {
    await client.query("ROLLBACK");
    console.error("[mesbo] Order could not be saved:", orderError instanceof Error ? orderError.message : orderError);
    return NextResponse.json({ error: "Your order couldn't be saved. Please try again in a moment." }, { status: 500 });
  } finally {
    client.release();
  }

  // Pay on delivery: the order counts now, so the recipient and buyer are told at once.
  if (!payOnline) await afterOrderConfirmed(orderId, origin);

  if (payOnline) {
    try {
      const { checkoutUrl } = await startOrderPayment(orderId, pricing, origin);
      return NextResponse.json(
        { id: orderId, orderNumber, giftId, paymentRequired: true, paymentMethod: method, checkoutUrl, currency: byChapa ? pricing.currency : "ETB", amountDue: convertFromEtb(totalEtb, byChapa ? pricing : { currency: "ETB", etbPerUsd: null }) },
        { status: 201 },
      );
    } catch (paymentError) {
      console.error(`[mesbo] Starting the ${paymentMethodNames[method!]} payment failed:`, paymentError instanceof Error ? paymentError.message : paymentError);
      await cancelPendingOrder(orderId).catch(() => undefined);
      return NextResponse.json(
        { error: "We couldn't open the payment page. Your order wasn't placed and nothing was charged. Please try again in a moment." },
        { status: 502 },
      );
    }
  }

  if (serviceRequest) await textAboutBooking(orderId, origin);
  // No online payment configured: the order stands as placed, unpaid. The recipient of a
  // gift is texted later, when a delivery person accepts the order.
  return NextResponse.json(
    { id: orderId, orderNumber, giftId, paymentRequired: false, ...(giftCode ? { messageCode: formatGiftCode(giftCode) } : {}) },
    { status: 201 },
  );
}
