// Shop owners sell their own products through Mesbo. The admin makes their account for
// one kind of product (a shop category); they add products and keep the stock right, and
// Mesbo checks each new or changed product before customers see it. Customers pay the
// owner's price plus Mesbo's service percent, and shipping by distance at checkout like
// every order; the owner earns their price.

export const shopLimits = {
  businessName: { min: 2, max: 80 },
  name: { min: 2, max: 80 },
  description: { min: 10, max: 1000 },
  images: 6,
  maxPrice: 1_000_000,
  maxStock: 100_000,
  maxPercent: 100,
  withdrawal: { min: 50, method: 40, account: 80 },
} as const;

/**
 * Mesbo's service charge, by band of the bag's total (the admin sets each number): below
 * lowLimit a fixed lowFee; from lowLimit to highLimit a percent of the total; above highLimit a
 * fixed highFee. Starts as 300 birr below 5,000, 10% to 7,000, 700 birr above.
 * Products show their own price; the charge is added once, on the whole bag, at checkout.
 */
export type ShopFees = { lowLimit: number; lowFee: number; servicePercent: number; highLimit: number; highFee: number };

export const defaultShopFees: ShopFees = { lowLimit: 5000, lowFee: 300, servicePercent: 10, highLimit: 7000, highFee: 700 };

/** Mesbo's service charge on an amount, to the cent. */
export function shopServiceCharge(amount: number, fees: ShopFees) {
  if (amount < fees.lowLimit) return fees.lowFee;
  if (amount <= fees.highLimit) return Math.round(amount * fees.servicePercent) / 100;
  return fees.highFee;
}

/**
 * Mesbo's service charge on a whole bag: the products and packages in it are added up first,
 * then the charge is worked out once from that total. A booked service isn't counted: it
 * carries its own Mesbo amount. Nothing in the bag, no charge.
 */
export const bagServiceCharge = (itemsTotal: number, fees: ShopFees) =>
  itemsTotal > 0 ? shopServiceCharge(itemsTotal, fees) : 0;

export type ShopProductReview = "waiting" | "approved" | "not-approved";

/** One of the owner's products, as they see it. */
export type OwnerProduct = {
  id: string;
  name: string;
  description: string;
  /** The owner's price, in birr. */
  price: number;
  /** What customers pay. */
  customerPrice: number;
  stock: number;
  images: string[];
  isActive: boolean;
  hiddenByAdmin: boolean;
  review: ShopProductReview;
  reviewNote: string | null;
  sold: number;
};

/** A product waiting for the admin. */
export type ShopProductForReview = Omit<OwnerProduct, "review" | "reviewNote" | "sold" | "isActive" | "hiddenByAdmin"> & {
  /** Whether Mesbo accepted the owner's papers; until then an approved product isn't for sale. */
  papersOk: boolean;
  businessName: string;
  ownerName: string;
  ownerPhone: string;
  category: string;
  changed: boolean;
  updatedAt: string;
};

export type ShopWithdrawal = {
  id: string;
  amount: number;
  method: string;
  account: string;
  status: "requested" | "paid" | "rejected";
  note: string | null;
  requestedAt: string;
  decidedAt: string | null;
  /** When sent: the bank's or telebirr's transaction number, and whether the admin attached the bill. */
  transactionRef: string | null;
  hasReceipt: boolean;
};

/** A transaction number from a bank or telebirr: letters, digits and - / . only. */
export function checkTransactionRef(value: unknown): string | null {
  const text = typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : "";
  return /^[A-Z0-9][A-Z0-9\-/.]{3,59}$/.test(text) ? text : null;
}

/** The owner's money: earned from delivered orders, still on the way, and taken out. */
/** balance: what Mesbo still owes the owner (money asked for stays in it until Mesbo sends it);
 * available: the part they can still ask for (balance minus what they already asked for). */
export type ShopBalance = { balance: number; available: number; pending: number; withdrawn: number; requested: number; earned: number };

export type ShopDashboard = {
  rating?: { average: number; count: number } | null;
  ratings?: { id: string; stars: number; name: string; text: string; ratedAt: string; product: string }[];
  businessName: string;
  category: string;
  fees: ShopFees;
  balance: ShopBalance;
  totals: { today: number; week: number; month: number; all: number; items: number; orders: number };
  /** The last 30 days in Ethiopia, oldest first: birr and pieces sold. */
  days: { date: string; amount: number; items: number }[];
  /** Best first. */
  products: { id: string; name: string; image: string; items: number; amount: number; lastSold: string | null; stock: number }[];
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: { day: number; amount: number; items: number }[];
  /** Hour of the day in Ethiopia, 0–23. */
  hours: { hour: number; amount: number; items: number }[];
};

export type ShopProductInput = {
  name: string;
  description: string;
  price: number;
  stock: number;
  images: string[];
  isActive: boolean;
};

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
// A new photo (JPEG data), or one already saved in cloud storage (its https address; the server
// checks it is one of ours).
const isPicture = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 700_000
  && (/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value) || /^https:\/\/[^\s"'<>]+\.(jpe?g|png|webp|gif)$/i.test(value));

/** Checks what an owner typed; used by the form and again by the server. */
export function checkShopProduct(value: unknown): { product: ShopProductInput } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const name = words(raw.name);
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const price = typeof raw.price === "number" ? Math.round(raw.price * 100) / 100 : NaN;
  if (name.length < shopLimits.name.min || name.length > shopLimits.name.max) return { error: "Give the product a name (2–80 characters)." };
  if (description.length < shopLimits.description.min || description.length > shopLimits.description.max) {
    return { error: "Describe the product in 10–1000 characters." };
  }
  if (!(price >= 1 && price <= shopLimits.maxPrice)) return { error: "Enter a price in birr, from 1 to 1,000,000." };
  const stock = checkStock(raw.stock);
  if (stock === null) return { error: "Enter how many you have: a whole number, 0 or more." };
  if (!Array.isArray(raw.images) || !raw.images.length) return { error: "Add at least one photo." };
  if (raw.images.length > shopLimits.images) return { error: "Add up to 6 photos." };
  if (!raw.images.every(isPicture)) return { error: "One of the photos can't be used. Add it again." };
  return { product: { name, description, price, stock, images: raw.images, isActive: raw.isActive !== false } };
}

/** Pieces in stock: a whole number from 0. */
export function checkStock(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= shopLimits.maxStock ? value : null;
}

/** A percent from 0 to 100, to two decimals. */
export function checkPercent(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= shopLimits.maxPercent ? Math.round(value * 100) / 100 : null;
}

/** Mesbo's charge in words, for the owner: "300 birr below 5,000 · 10% from 5,000 to 7,000 · 700 birr above 7,000". */
export function chargeInWords(fees: ShopFees, t: (text: string, values?: Record<string, string | number>) => string) {
  const birr = (amount: number) => amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return t("{lowFee} birr below {lowLimit} birr · {percent}% from {lowLimit} to {highLimit} birr · {highFee} birr above {highLimit} birr", {
    lowFee: birr(fees.lowFee), lowLimit: birr(fees.lowLimit), percent: fees.servicePercent, highLimit: birr(fees.highLimit), highFee: birr(fees.highFee),
  });
}

/** The service charge bands the admin saves. */
export function checkShopFees(value: unknown): ShopFees | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const birr = (key: string, min: number) => {
    const number = raw[key];
    return typeof number === "number" && Number.isFinite(number) && number >= min && number <= 10_000_000 ? Math.round(number * 100) / 100 : null;
  };
  const lowLimit = birr("lowLimit", 1), highLimit = birr("highLimit", 1), lowFee = birr("lowFee", 0), highFee = birr("highFee", 0);
  const servicePercent = checkPercent(raw.servicePercent);
  if (lowLimit === null || highLimit === null) return { error: "Enter both price limits in birr (more than 0)." };
  if (highLimit < lowLimit) return { error: "The second price limit must be at least the first." };
  if (lowFee === null || highFee === null) return { error: "Enter the fixed charges in birr (0 or more)." };
  if (servicePercent === null) return { error: "Enter a percent from 0 to 100." };
  return { lowLimit, lowFee, servicePercent, highLimit, highFee };
}

/** A withdrawal the owner asks for; the balance is checked on the server. */
export function checkWithdrawal(value: unknown): { amount: number; method: string; account: string } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const amount = typeof raw.amount === "number" ? Math.round(raw.amount * 100) / 100 : NaN;
  const method = words(raw.method);
  const account = words(raw.account);
  if (!(amount >= shopLimits.withdrawal.min)) return { error: "Withdraw at least 50 birr." };
  if (method.length < 2 || method.length > shopLimits.withdrawal.method) return { error: "Say where to send it: telebirr, or the name of your bank." };
  if (account.length < 4 || account.length > shopLimits.withdrawal.account) return { error: "Enter the phone or account number to send it to." };
  return { amount, method, account };
}
