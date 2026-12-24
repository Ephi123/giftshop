import type { OrderRide } from "./rides";
import { checkGiftFit, type GiftFit } from "./giftFinder";
import { formatMoney } from "./money";
import { isParcelSize, type ParcelSize } from "./shipping";
import type { OrderService } from "./services";
import type { OrderSeller } from "./trust";
import { formatQuantity, isStoredQuantity, isValidQuantity, roundQuantity, kgSteps, type SaleUnit, isSaleUnit, isUnitStep, asSaleUnit, soldByAmount } from "./units";
export type Product = {
  /** During a holiday sale: the usual price (price is then the sale price). */
  regularPrice?: number;
  id: string;
  createdAt?: string;
  name: string;
  category: string;
  price: number;
  description: string;
  image: string;
  color: string;
  tag?: string;
  /** Pieces, or kilograms for products sold by weight. */
  stockQuantity?: number;
  /** How it is sold (kg, litre, pair…); the price is per one. Absent: by the piece. */
  saleUnit?: SaleUnit;
  /** For kg products: the step customers buy in (0.25, 0.5 or 1 kg). */
  unitStep?: number;
  gallery?: string[];
  /** A GIF made from the photos above, going round the product. */
  animation?: string;
  colors?: ProductColor[];
  sizes?: string[];
  /** A choice's own usual price (before any sale), by its name; others cost price. */
  sizePrices?: Record<string, number>;
  /** Each choice's own stock (shoe sizes, S/M/L…), by its name; then stockQuantity is their total. */
  sizeStock?: Record<string, number>;
  /** Who it is a good gift for, set by the admin; absent: not set yet, so everyone. */
  fit?: GiftFit;
  /** How big it is to deliver; absent: small. The delivery fee follows. */
  parcel?: ParcelSize;
  /** A shop owner's product: their business name, and what buyers gave it. */
  seller?: string;
  /** Their public page (/sellers/…). */
  sellerId?: string;
  /** The delivery city their shop is in. */
  sellerCityId?: string;
  rating?: { average: number; count: number };
};

export type ProductColor = {
  name: string;
  hex: string;
  images?: string[];
};

export type CartEntry = {
  productId: string;
  quantity: number;
  options: Record<string, string>;
};

export type CartState = Record<string, CartEntry>;

export type CustomerAccount = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  provider: "google-demo" | "phone-demo" | "google" | "phone" | "email" | "telegram";
};

export type OrderStatus = "Placed" | "Processing" | "Shipped" | "Delivered";

export type DeliveryAddress = {
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  /** Optional map pin the customer dropped for the delivery spot. */
  latitude?: number | null;
  longitude?: number | null;
  /** When the gift recipient confirmed or corrected the spot (from their SMS link). */
  locationConfirmedAt?: string | null;
};

/** Text fields of a delivery address (everything but the map pin). */
export type DeliveryTextField = Exclude<keyof DeliveryAddress, "latitude" | "longitude" | "locationConfirmedAt">;

/** A link that opens the pinned spot in the phone's maps app, with directions available. */
export function deliveryMapLink(delivery: Pick<DeliveryAddress, "latitude" | "longitude">): string | null {
  if (typeof delivery.latitude !== "number" || typeof delivery.longitude !== "number") return null;
  return `https://www.google.com/maps/search/?api=1&query=${delivery.latitude},${delivery.longitude}`;
}

export type OrderItem = {
  /** The booked service itself; the other items are what goes with it. */
  isService?: boolean;
  id: string;
  name: string;
  /** Per piece, or per one unit (kg, litre…) when unit is set. */
  price: number;
  quantity: number;
  unit?: SaleUnit;
  /** A package line: what one package holds. */
  contents?: { productId: string; name: string; quantity: number; unit?: SaleUnit }[];
  image: string;
  options?: Record<string, string>;
};

export type GiftReply = {
  id: string;
  /** null: a written thank-you with no recording. */
  mediaType: "video" | "audio" | null;
  note: string;
  createdAt: string;
  seen: boolean;
};

export type OrderGift = {
  id: string;
  recipient: string;
  note: string;
  unlockAt: string;
  mediaType: "video" | "audio" | null;
  mediaName: string;
  song?: { id: string; title: string; artist: string; audioVersion: number };
  replies?: GiftReply[];
};

export type ShopOrder = {
  id: string;
  orderNumber: string;
  placedAt: string;
  customer: CustomerAccount;
  delivery?: DeliveryAddress;
  giftId?: string;
  giftOpenedAt?: string;
  giftMessageCode?: string;
  giftRecipientNotifiedAt?: string;
  giftReplyCount?: number;
  gift?: OrderGift;
  /** The booked service this order's products go with. */
  service?: OrderService;
  /** For the customer: the shop owners and service owner in the order, to rate or report. */
  sellers?: OrderSeller[];
  deliveryPersonId?: string;
  /** When the assigned delivery person accepted the order. */
  deliveryAcceptedAt?: string;
  items: OrderItem[];
  status: OrderStatus;
  trackingNumber: string;
  /** unpaid: no online payment; pending: waiting for Chapa; paid; cancelled. */
  paymentStatus?: "unpaid" | "pending" | "paid" | "cancelled";
  /** What the buyer pays in, and how much (prices and items are in ETB). */
  currency?: "ETB" | "USD";
  amountDue?: number;
  /** Shipping in birr, included in amountDue, and the km it was charged for. */
  shippingFee?: number;
  /** Mesob's service charge in birr, worked out once on the bag's total; included in amountDue. */
  serviceCharge?: number;
  /** How it is paid online: Payo or Chapa. */
  paymentMethod?: "payo" | "chapa";
  /** Chapa's fee in birr (paying by Chapa in Ethiopia); included in amountDue. */
  paymentFee?: number;
  /** The holiday sale it was placed in; item prices already have it taken off. */
  sale?: { name: string; percent: number };
  /** A promo code used on it, and what it took off (birr). */
  promo?: { code: string; percent: number; discount: number };
  /** A ride to the booked service, and its fare in birr (included in amountDue). */
  ride?: OrderRide;
  rideFee?: number;
  /** The epoxy QR keepsake for a gift with a message, in birr. */
  keepsakeFee?: number;
  /** The spend discount Mesob gave (spent enough in one order): its percent and the birr it took off. */
  spendDiscount?: { percent: number; discount: number };
  /** The delivery spot moved farther: shipping still owed, and already paid on top (birr). */
  extraShippingDue?: number;
  extraShippingPaid?: number;
  /** The new spot's distance from where it's sent. */
  extraShippingKm?: number;
  /** Admin: the dealer whose code came with it. */
  dealer?: string;
  shippingKm?: number;
  exchangeRate?: number;
  exchangeRateDate?: string;
  paidAt?: string;
};

export const productsStorageKey = "little-moments-products";
export const cartStorageKey = "little-moments-cart";
export const ordersStorageKey = "little-moments-orders";
export const customerStorageKey = "little-moments-customer";

export const defaultProducts: Product[] = [
  {
    id: "sunny-blooms",
    stockQuantity: 16,
    name: "The Sunny Day Bunch",
    category: "Flowers",
    price: 42,
    description: "Seasonal stems, wrapped by hand.",
    image:
      "https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=800&q=85",
    color: "#f6e8df",
    tag: "Bestseller",
    gallery: [
      "https://images.unsplash.com/photo-1494972308805-463bc619d34e?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1525310072745-f49212b5ac6d?auto=format&fit=crop&w=1000&q=85",
    ],
    colors: [
      { name: "Highland green", hex: "#59724f" },
      { name: "Sunrise", hex: "#d59b46" },
      { name: "Garden mix", hex: "#c98478" },
    ],
    sizes: ["Petite", "Classic", "Grande"],
  },
  {
    id: "little-rituals",
    stockQuantity: 12,
    name: "Little Rituals Candle",
    category: "For the home",
    price: 28,
    description: "A soft, slow-burning Sunday scent.",
    image:
      "https://images.unsplash.com/photo-1603006905003-be475563bc59?auto=format&fit=crop&w=800&q=85",
    color: "#e8e9df",
    gallery: [
      "https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=1000&q=85",
    ],
    colors: [
      { name: "Limestone", hex: "#d9d3c7" },
      { name: "Clay", hex: "#b76c50" },
      { name: "Forest", hex: "#425e4a" },
    ],
    sizes: ["Small", "Standard"],
  },
  {
    id: "good-morning",
    stockQuantity: 20,
    name: "Good Morning Mug",
    category: "For the home",
    price: 24,
    description: "Hand-thrown stoneware for daily comforts.",
    image:
      "https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=800&q=85",
    color: "#eee2d1",
    tag: "Small joy",
    gallery: [
      "https://images.unsplash.com/photo-1577937927133-66ef06acdf18?auto=format&fit=crop&w=1000&q=85",
    ],
    colors: [
      { name: "Oat", hex: "#d7c8ac" },
      { name: "Forest", hex: "#52694e" },
      { name: "Terracotta", hex: "#b86f55" },
    ],
    sizes: ["12 oz"],
  },
  {
    id: "soft-landing",
    stockQuantity: 9,
    name: "Soft Landing Throw",
    category: "For the home",
    price: 68,
    description: "A little extra cozy for their favorite chair.",
    image:
      "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=800&q=85",
    color: "#e6e9e3",
    gallery: [
      "https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=1000&q=85",
    ],
    colors: [
      { name: "Meadow", hex: "#77866b" },
      { name: "Honey", hex: "#c19554" },
      { name: "Spice", hex: "#a65c4c" },
    ],
    sizes: ["Throw", "Oversized"],
  },
  {
    id: "sweet-note",
    stockQuantity: 14,
    name: "The Sweet Note Box",
    category: "Treats",
    price: 36,
    description: "Small-batch chocolates for a big-day feeling.",
    image:
      "https://images.unsplash.com/photo-1548907040-4d42faa8c8b2?auto=format&fit=crop&w=800&q=85",
    color: "#f1e1dc",
    tag: "Made nearby",
    gallery: [
      "https://images.unsplash.com/photo-1481391319762-47dff72954d9?auto=format&fit=crop&w=1000&q=85",
    ],
    sizes: ["Box of 6", "Box of 12"],
  },
  {
    id: "weekend-pages",
    stockQuantity: 18,
    name: "Weekend Pages Journal",
    category: "Little keepsakes",
    price: 22,
    description: "For lists, daydreams, and everything in between.",
    image:
      "https://images.unsplash.com/photo-1531346878377-a5be20888e57?auto=format&fit=crop&w=800&q=85",
    color: "#ebe5d8",
    gallery: [
      "https://images.unsplash.com/photo-1517842645767-c639042777db?auto=format&fit=crop&w=1000&q=85",
    ],
    colors: [
      { name: "Sand", hex: "#d6c3a3" },
      { name: "Ink", hex: "#45544b" },
      { name: "Rust", hex: "#a65c4c" },
    ],
    sizes: ["A5"],
  },
];

export function isProduct(value: unknown): value is Product {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    (record.createdAt === undefined ||
      (typeof record.createdAt === "string" && Number.isFinite(Date.parse(record.createdAt)))) &&
    typeof record.name === "string" &&
    typeof record.category === "string" &&
    typeof record.price === "number" &&
    Number.isFinite(record.price) &&
    record.price > 0 &&
    typeof record.description === "string" &&
    typeof record.image === "string" &&
    typeof record.color === "string" &&
    (record.tag === undefined || typeof record.tag === "string") &&
    (record.saleUnit === undefined || isSaleUnit(record.saleUnit)) &&
    (record.unitStep === undefined || isUnitStep(asSaleUnit(record.saleUnit), record.unitStep)) &&
    (record.stockQuantity === undefined ||
      (typeof record.stockQuantity === "number" &&
        (soldByAmount({ saleUnit: asSaleUnit(record.saleUnit) }) ? record.stockQuantity === 0 || isStoredQuantity(record.stockQuantity) : Number.isInteger(record.stockQuantity)) &&
        record.stockQuantity >= 0)) &&
    (record.fit === undefined || "fit" in checkGiftFit(record.fit)) &&
    (record.parcel === undefined || isParcelSize(record.parcel)) &&
    (record.animation === undefined || typeof record.animation === "string") &&
    (record.gallery === undefined ||
      (Array.isArray(record.gallery) && record.gallery.every((image) => typeof image === "string"))) &&
    (record.colors === undefined ||
      (Array.isArray(record.colors) &&
        record.colors.every((color) => {
          if (typeof color !== "object" || color === null) return false;
          const option = color as Record<string, unknown>;
          return (
            typeof option.name === "string" &&
            typeof option.hex === "string" &&
            (option.images === undefined ||
              (Array.isArray(option.images) &&
                option.images.every((image) => typeof image === "string")))
          );
        }))) &&
    (record.sizes === undefined ||
      (Array.isArray(record.sizes) && record.sizes.every((size) => typeof size === "string"))) &&
    (record.sizeStock === undefined ||
      (typeof record.sizeStock === "object" && record.sizeStock !== null && !Array.isArray(record.sizeStock) &&
        Object.entries(record.sizeStock).every(([size, stock]) =>
          Array.isArray(record.sizes) && record.sizes.includes(size) && typeof stock === "number" &&
          (stock === 0 || (soldByAmount({ saleUnit: asSaleUnit(record.saleUnit) }) ? isStoredQuantity(stock) : Number.isInteger(stock) && stock > 0))))) &&
    (record.sizePrices === undefined ||
      (typeof record.sizePrices === "object" && record.sizePrices !== null && !Array.isArray(record.sizePrices) &&
        Object.entries(record.sizePrices).every(([size, price]) =>
          Array.isArray(record.sizes) && record.sizes.includes(size) && typeof price === "number" && Number.isFinite(price) && price > 0 && Math.round(price * 100) === price * 100)))
  );
}

export function isCustomerAccount(value: unknown): value is CustomerAccount {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    (record.email === undefined || typeof record.email === "string") &&
    (record.phone === undefined || typeof record.phone === "string") &&
    (typeof record.email === "string" || typeof record.phone === "string") &&
    (record.provider === "google-demo" ||
      record.provider === "phone-demo" ||
      record.provider === "google" ||
      record.provider === "phone" ||
      record.provider === "email")
  );
}

export function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((item) => typeof item === "string");
}

export function isShopOrder(value: unknown): value is ShopOrder {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.orderNumber === "string" &&
    typeof record.placedAt === "string" &&
    Number.isFinite(Date.parse(record.placedAt)) &&
    isCustomerAccount(record.customer) &&
    (record.delivery === undefined || isDeliveryAddress(record.delivery)) &&
    (record.giftId === undefined || typeof record.giftId === "string") &&
    (record.gift === undefined || isOrderGift(record.gift)) &&
    (record.deliveryPersonId === undefined || typeof record.deliveryPersonId === "string") &&
    (record.deliveryAcceptedAt === undefined || typeof record.deliveryAcceptedAt === "string") &&
    Array.isArray(record.items) &&
    record.items.every((item) => {
      if (typeof item !== "object" || item === null) return false;
      const line = item as Record<string, unknown>;
      return (
        typeof line.id === "string" &&
        typeof line.name === "string" &&
        typeof line.price === "number" &&
        Number.isFinite(line.price) &&
        line.price > 0 &&
        isStoredQuantity(line.quantity) &&
        (line.unit === undefined || isSaleUnit(line.unit)) &&
        typeof line.image === "string" &&
        (line.options === undefined || isStringRecord(line.options))
      );
    }) &&
    (record.status === "Placed" ||
      record.status === "Processing" ||
      record.status === "Shipped" ||
      record.status === "Delivered") &&
    typeof record.trackingNumber === "string"
  );
}

function isOrderGift(value: unknown): value is OrderGift {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" &&
    typeof record.recipient === "string" &&
    typeof record.note === "string" &&
    typeof record.unlockAt === "string" &&
    Number.isFinite(Date.parse(record.unlockAt)) &&
    (record.mediaType === "video" || record.mediaType === "audio" || record.mediaType === null) &&
    typeof record.mediaName === "string";
}

function isDeliveryAddress(value: unknown): value is DeliveryAddress {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.recipientName === "string" &&
    typeof record.phone === "string" &&
    typeof record.addressLine1 === "string" &&
    typeof record.addressLine2 === "string" &&
    typeof record.city === "string" &&
    typeof record.region === "string" &&
    typeof record.postalCode === "string" &&
    typeof record.country === "string" &&
    (record.latitude == null || typeof record.latitude === "number") &&
    (record.longitude == null || typeof record.longitude === "number")
  );
}

function readArray<T>(
  key: string,
  isItem: (value: unknown) => value is T,
): T[] {
  const stored = window.localStorage.getItem(key);
  if (!stored) return [];
  const parsed: unknown = JSON.parse(stored);
  if (!Array.isArray(parsed) || !parsed.every(isItem)) {
    throw new Error(`Saved data for "${key}" has an invalid format.`);
  }
  return parsed;
}

export function readProducts(): Product[] {
  const stored = window.localStorage.getItem(productsStorageKey);
  if (!stored) return defaultProducts;
  return readArray(productsStorageKey, isProduct);
}

export function getProductStock(product: Product): number {
  return product.stockQuantity ?? 20;
}

/** How many there are of the choice made (its own stock, when it counts one), or of the product. */
export function stockFor(product: Product, options?: Record<string, string>): number {
  const own = options?.Size !== undefined ? product.sizeStock?.[options.Size] : undefined;
  return own ?? getProductStock(product);
}

/** How many more of a product, and of the chosen size, can go in the bag next to what is there. */
export function roomInBag(cart: CartState, product: Product, options: Record<string, string>, exceptKey?: string): number {
  const others = Object.entries(cart).filter(([key, entry]) => key !== exceptKey && entry.productId === product.id).map(([, entry]) => entry);
  const total = roundQuantity(getProductStock(product) - others.reduce((sum, entry) => sum + entry.quantity, 0));
  if (options.Size === undefined || product.sizeStock?.[options.Size] === undefined) return total;
  const sameSize = others.filter((entry) => entry.options.Size === options.Size).reduce((sum, entry) => sum + entry.quantity, 0);
  return Math.min(total, roundQuantity(product.sizeStock[options.Size] - sameSize));
}

export function sortProductsByNewest(products: Product[]): Product[] {
  return products.slice().sort((a, b) => {
    const aCreatedAt = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bCreatedAt = b.createdAt ? Date.parse(b.createdAt) : 0;
    return bCreatedAt - aCreatedAt;
  });
}

export function readOrders(): ShopOrder[] {
  return readArray(ordersStorageKey, isShopOrder);
}

export function readCustomer(): CustomerAccount | null {
  const stored = window.localStorage.getItem(customerStorageKey);
  if (!stored) return null;
  const parsed: unknown = JSON.parse(stored);
  if (!isCustomerAccount(parsed)) {
    throw new Error("Saved customer account has an invalid format.");
  }
  return parsed;
}

export function readCart(): CartState {
  const stored = window.localStorage.getItem(cartStorageKey);
  if (!stored) return {};
  const parsed: unknown = JSON.parse(stored);
  const cart = normalizeCart(parsed);
  if (!cart) {
    throw new Error("Saved cart has an invalid format.");
  }
  return cart;
}

function normalizeCart(value: unknown): CartState | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  const cart: CartState = {};
  for (const [key, entry] of entries) {
    if (typeof entry === "number" && Number.isInteger(entry) && entry > 0) {
      cart[key] = { productId: key, quantity: entry, options: {} };
      continue;
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
    const line = entry as Record<string, unknown>;
    if (
      typeof line.productId !== "string" ||
      !isStoredQuantity(line.quantity) ||
      !isStringRecord(line.options)
    ) {
      return null;
    }
    cart[key] = {
      productId: line.productId,
      quantity: line.quantity,
      options: line.options,
    };
  }
  return cart;
}

/** A choice's own price, with the product's sale (if any) taken off it the same way. */
export function choicePrice(own: number, price: number, regularPrice?: number): number {
  return regularPrice && regularPrice > 0 && regularPrice !== price ? Math.round((own * price) / regularPrice * 100) / 100 : own;
}

/** The price of one for the choice made (e.g. Big), or the product's price. */
export function priceFor(product: Product, options?: Record<string, string>): number {
  const own = options?.Size !== undefined ? product.sizePrices?.[options.Size] : undefined;
  return own === undefined ? product.price : choicePrice(own, product.price, product.regularPrice);
}

/** The lowest price of a product with choices: "from …" on cards. */
export function lowestPrice(product: Product): number {
  return Math.min(product.price, ...(product.sizes || []).map((size) => priceFor(product, { Size: size })));
}

export function defaultProductOptions(product: Product): Record<string, string> {
  const options: Record<string, string> = {};
  if (product.colors?.length) options.Color = product.colors[0].name;
  // The first size still in stock, when sizes count their own.
  if (product.sizes?.length) options.Size = product.sizes.find((size) => (product.sizeStock?.[size] ?? 1) > 0) ?? product.sizes[0];
  return options;
}

export function productImageForOptions(product: Product, options: Record<string, string>): string {
  const selectedColor = product.colors?.find((color) => color.name === options.Color);
  return selectedColor?.images?.[0] || product.image;
}

export class ProductStockLimitError extends Error {
  constructor(readonly productName: string, readonly remaining: number, readonly unit?: SaleUnit) {
    super(remaining <= 0 ? `${productName} is sold out.` : `Only ${formatQuantity(remaining, unit)} ${productName} left in stock.`);
  }

  /** The message in the visitor's language. */
  translated(t: (text: string, vars?: Record<string, string | number>) => string): string {
    return this.remaining <= 0
      ? t("{name} is sold out.", { name: this.productName })
      : t("Only {count} {name} left in stock.", { count: formatQuantity(this.remaining, this.unit), name: this.productName });
  }
}

export function addProductToCart(
  cart: CartState,
  product: Product,
  options: Record<string, string>,
  quantity = 1,
): CartState {
  const key = `${encodeURIComponent(product.id)}::${Object.entries(options)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join("&")}`;
  const current = cart[key];
  // Counts the whole product, and the chosen size when it has its own stock.
  const remaining = roomInBag(cart, product, options);
  if (!isValidQuantity(quantity, product) || quantity > remaining + 1e-9) {
    throw new ProductStockLimitError(options.Size && product.sizeStock?.[options.Size] !== undefined ? `${product.name} (${options.Size})` : product.name, remaining, product.saleUnit);
  }
  return {
    ...cart,
    [key]: {
      productId: product.id,
      quantity: roundQuantity((current?.quantity || 0) + quantity),
      options,
    },
  };
}

/** Formats a catalog price. Catalog prices are always in Ethiopian Birr (ETB);
 *  shoppers abroad see USD through usePricing(). */
export function formatPrice(value: number): string {
  return formatMoney(value, "ETB");
}
