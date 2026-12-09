// Shared form validation for Mesbo.
// Every rule here runs in the browser (instant, field-level messages) and on the
// server (the API never trusts the browser). Keep both sides using these helpers
// so the limits always match.

export type FieldErrors<K extends string = string> = Partial<Record<K, string>>;

export function hasErrors(errors: FieldErrors): boolean {
  return Object.values(errors).some(Boolean);
}

export function firstError(errors: FieldErrors): string {
  return Object.values(errors).find(Boolean) || "";
}

export const limits = {
  personName: { min: 2, max: 70 },
  recipientName: { min: 2, max: 90 },
  addressLine1: { min: 3, max: 120 },
  addressLine2: { max: 100 },
  city: { min: 2, max: 60 },
  region: { min: 2, max: 60 },
  postalCode: { max: 20 },
  country: { min: 2, max: 60 },
  accountPassword: { min: 12, max: 128 },
  giftNote: { max: 240 },
  giftPassword: { min: 4, max: 32 },
  giftMediaBytes: 2 * 1024 * 1024,
  giftMaxDaysAhead: 365,
  giftReplyNote: { max: 240 },
  giftRepliesPerGift: 3,
  productName: { min: 2, max: 90 },
  productCategory: { min: 2, max: 40 },
  productDescription: { min: 10, max: 180 },
  productTag: { max: 25 },
  productPriceMax: 1_000_000,
  productStockMax: 100_000,
  productSizeName: { max: 20 },
  productSizesMax: 12,
  productColorName: { max: 35 },
  trackingNumber: { max: 80 },
} as const;

const letterPattern = /\p{L}/u;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// ---------- People & contact ----------

export function validatePersonName(value: string, label = "name", max: number = limits.personName.max): string {
  const name = text(value);
  if (!name) return `Enter the ${label}.`;
  if (name.length < limits.personName.min) return `The ${label} is too short.`;
  if (name.length > max) return `Keep the ${label} under ${max} characters.`;
  if (!letterPattern.test(name)) return `The ${label} must contain letters.`;
  if (/[<>{}]/.test(name)) return `The ${label} contains characters that aren't allowed.`;
  return "";
}

/**
 * Turns common Ethiopian and international phone formats into E.164.
 * 0912345678, 912345678, 251912345678 and +251 91 234 5678 all become +251912345678.
 * Returns "" when the number can't be understood.
 */
export function toE164Phone(value: string): string {
  const raw = text(value).replace(/[\s().-]/g, "");
  if (!raw) return "";
  let phone = raw;
  if (phone.startsWith("00")) phone = `+${phone.slice(2)}`;
  if (/^0[79]\d{8}$/.test(phone)) phone = `+251${phone.slice(1)}`;
  else if (/^[79]\d{8}$/.test(phone)) phone = `+251${phone}`;
  else if (/^251[79]\d{8}$/.test(phone)) phone = `+${phone}`;
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) return "";
  // Ethiopian mobile numbers have exactly 9 digits after +251 and start with 9 or 7.
  if (phone.startsWith("+251") && !/^\+251[79]\d{8}$/.test(phone)) return "";
  return phone;
}

export function validatePhone(value: string, label = "phone number"): string {
  if (!text(value)) return `Enter the ${label}.`;
  if (!toE164Phone(value)) {
    return `Enter a valid ${label}, such as 0912 345 678 or +251 912 345 678.`;
  }
  return "";
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(value: string): string {
  const email = text(value);
  if (!email) return "Enter your email address.";
  if (email.length > 254 || !emailPattern.test(email)) return "Enter a valid email address, such as name@example.com.";
  return "";
}

export function validateLogin(value: string): string {
  const login = text(value);
  if (!login) return "Enter your email or phone number.";
  if (login.includes("@")) return validateEmail(login);
  return toE164Phone(login) ? "" : "Enter a valid email address or phone number.";
}

export function validateNewPassword(value: string, label = "password"): string {
  if (!value) return `Choose a ${label}.`;
  if (value.length < limits.accountPassword.min) {
    return `Use at least ${limits.accountPassword.min} characters for the ${label}.`;
  }
  if (value.length > limits.accountPassword.max) {
    return `Keep the ${label} under ${limits.accountPassword.max} characters.`;
  }
  if (/^(.)\1+$/.test(value)) return `The ${label} can't be one repeated character.`;
  return "";
}

export type PasswordStrength = { score: 0 | 1 | 2 | 3 | 4; label: string };

export function passwordStrength(value: string): PasswordStrength {
  if (!value) return { score: 0, label: "" };
  let score = 0;
  if (value.length >= limits.accountPassword.min) score += 1;
  if (value.length >= 16) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) && /[^A-Za-z0-9]/.test(value)) score += 1;
  if (value.length < limits.accountPassword.min) score = Math.min(score, 1);
  const labels = ["", "Too weak", "Fair", "Good", "Strong"];
  const clamped = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;
  return { score: clamped, label: labels[clamped] };
}

export function validateConfirmation(password: string, confirmation: string): string {
  if (!confirmation) return "Type the password again to confirm it.";
  return password === confirmation ? "" : "The passwords don't match.";
}

export function validateOtp(value: string, label = "verification code"): string {
  const code = text(value);
  if (!code) return `Enter the 6-digit ${label}.`;
  return /^\d{6}$/.test(code) ? "" : `The ${label} is exactly 6 digits.`;
}

// ---------- Account forms ----------

export type SignInFields = "login" | "password";
export function validateSignIn(values: { login: string; password: string }): FieldErrors<SignInFields> {
  return {
    login: validateLogin(values.login),
    password: values.password ? "" : "Enter your password.",
  };
}

export type EmailSignupFields = "name" | "email" | "password" | "confirmPassword";
export function validateEmailSignup(values: {
  name: string; email: string; password: string; confirmPassword: string;
}): FieldErrors<EmailSignupFields> {
  return {
    name: validatePersonName(values.name, "full name"),
    email: validateEmail(values.email),
    password: validateNewPassword(values.password),
    confirmPassword: validateConfirmation(values.password, values.confirmPassword),
  };
}

export type PhoneSignupFields = "name" | "phone";
export function validatePhoneSignup(values: { name: string; phone: string }): FieldErrors<PhoneSignupFields> {
  return {
    name: validatePersonName(values.name, "full name"),
    phone: validatePhone(values.phone),
  };
}

export type PasswordChangeFields = "currentPassword" | "newPassword" | "confirmNewPassword";
export function validatePasswordChange(values: {
  currentPassword: string; newPassword: string; confirmNewPassword: string; requireCurrent: boolean;
}): FieldErrors<PasswordChangeFields> {
  return {
    currentPassword: values.requireCurrent && !values.currentPassword ? "Enter your current password." : "",
    newPassword: validateNewPassword(values.newPassword, "new password") ||
      (values.requireCurrent && values.currentPassword && values.newPassword === values.currentPassword
        ? "Choose a password different from your current one."
        : ""),
    confirmNewPassword: validateConfirmation(values.newPassword, values.confirmNewPassword),
  };
}

// ---------- Checkout & gift ----------

export type DeliveryFields =
  | "recipientName" | "phone" | "addressLine1" | "addressLine2"
  | "city" | "region" | "postalCode" | "country";

export type DeliveryValues = Record<DeliveryFields, string>;

function lengthRule(value: string, label: string, rule: { min?: number; max: number }, required: boolean): string {
  const trimmed = text(value);
  if (!trimmed) return required ? `Enter the ${label}.` : "";
  if (rule.min && trimmed.length < rule.min) return `The ${label} is too short.`;
  if (trimmed.length > rule.max) return `Keep the ${label} under ${rule.max} characters.`;
  return "";
}

export function validateDelivery(values: DeliveryValues): FieldErrors<DeliveryFields> {
  return {
    recipientName: validatePersonName(values.recipientName, "recipient's name", limits.recipientName.max),
    phone: validatePhone(values.phone, "recipient's phone number"),
    addressLine1: lengthRule(values.addressLine1, "street address or landmark", limits.addressLine1, true),
    addressLine2: lengthRule(values.addressLine2, "apartment or house details", limits.addressLine2, false),
    city: lengthRule(values.city, "city", limits.city, true),
    region: lengthRule(values.region, "region or sub-city", limits.region, true),
    postalCode: text(values.postalCode) && !/^[A-Za-z0-9 -]{2,20}$/.test(text(values.postalCode))
      ? "Use letters and numbers only for the postal code."
      : "",
    country: lengthRule(values.country, "country", limits.country, true),
  };
}

export type GiftFields = "note" | "password" | "unlockAt" | "media";

export function validateGiftMessage(values: {
  note: string;
  password: string;
  unlockAt: string;
  media?: { type: string; size: number } | null;
  requireMedia?: boolean;
  now?: number;
}): FieldErrors<GiftFields> {
  const now = values.now ?? Date.now();
  const unlockTime = Date.parse(values.unlockAt);
  let unlockError = "";
  if (!values.unlockAt || !Number.isFinite(unlockTime)) unlockError = "Choose when the message opens.";
  else if (unlockTime < now - 60_000) unlockError = "Choose a time in the future so the surprise stays a surprise.";
  else if (unlockTime > now + limits.giftMaxDaysAhead * 86_400_000) unlockError = "Choose a time within the next 12 months.";

  let mediaError = "";
  if (values.requireMedia !== false) {
    if (!values.media) mediaError = "Add a video or voice note.";
    else if (!/^(video|audio)\//.test(values.media.type)) mediaError = "Choose a video or audio file (MP4, MOV, MP3, M4A, WAV, OGG, WEBM).";
    else if (values.media.size <= 0) mediaError = "That file is empty. Choose another one.";
    else if (values.media.size > limits.giftMediaBytes) mediaError = "Choose a file smaller than 2 MB. Short clips (about 20–30 seconds) work best.";
  }

  const password = values.password;
  let passwordError = "";
  if (!password) passwordError = "Set a password the recipient will enter.";
  else if (password !== password.trim()) passwordError = "Remove spaces from the start or end of the password.";
  else if (password.length < limits.giftPassword.min) passwordError = `Use at least ${limits.giftPassword.min} characters.`;
  else if (password.length > limits.giftPassword.max) passwordError = `Keep the password under ${limits.giftPassword.max} characters.`;

  return {
    note: text(values.note).length > limits.giftNote.max ? `Keep the note under ${limits.giftNote.max} characters.` : "",
    password: passwordError,
    unlockAt: unlockError,
    media: mediaError,
  };
}

export type GiftReplyFields = "note" | "media";

/** A recipient's thank-you reply: a video or voice message plus an optional short note. */
export function validateGiftReply(values: {
  note: string;
  media?: { type: string; size: number } | null;
}): FieldErrors<GiftReplyFields> {
  let mediaError = "";
  if (!values.media) mediaError = "Record or upload a video or voice message.";
  else if (!/^(video|audio)\//.test(values.media.type)) mediaError = "Choose a video or audio file (MP4, MOV, MP3, M4A, WAV, OGG, WEBM).";
  else if (values.media.size <= 0) mediaError = "That file is empty. Choose another one.";
  else if (values.media.size > limits.giftMediaBytes) mediaError = "Choose a file smaller than 2 MB. Short clips (about 20–30 seconds) work best.";
  return {
    note: text(values.note).length > limits.giftReplyNote.max ? `Keep the note under ${limits.giftReplyNote.max} characters.` : "",
    media: mediaError,
  };
}

export function validateGiftPasswordEntry(value: string): string {
  if (!value) return "Enter the password from your gift giver.";
  if (value.length > 200) return "That password is too long.";
  return "";
}

// ---------- Admin: products ----------

export type ProductFields =
  | "name" | "category" | "price" | "stockQuantity" | "description"
  | "image" | "gallery" | "colors" | "sizes" | "tag";

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function validateProduct(values: {
  name: string; category: string; price: string | number; stockQuantity: string | number;
  description: string; image: string; galleryUrls: string[];
  colors: { name: string; hex: string; images?: string[] }[];
  sizes: string[]; tag: string;
}): FieldErrors<ProductFields> {
  const priceText = String(values.price).trim();
  const price = Number(priceText);
  const stockText = String(values.stockQuantity).trim();
  const stock = Number(stockText);

  let priceError = "";
  if (!priceText) priceError = "Enter a price.";
  else if (!Number.isFinite(price) || price <= 0) priceError = "The price must be greater than zero.";
  else if (price > limits.productPriceMax) priceError = "That price is too high. Check the amount.";
  else if (!/^\d+(\.\d{1,2})?$/.test(priceText) && typeof values.price === "string") priceError = "Use at most two decimal places.";

  let stockError = "";
  if (!stockText) stockError = "Enter how many are in stock (0 or more).";
  else if (!Number.isInteger(stock) || stock < 0) stockError = "Stock must be a whole number of 0 or more.";
  else if (stock > limits.productStockMax) stockError = "That stock quantity is too high.";

  const colorNames = new Set<string>();
  let colorError = "";
  for (const option of values.colors) {
    const name = text(option.name);
    if (!name) { colorError = "Give every colour option a name."; break; }
    if (name.length > limits.productColorName.max) { colorError = `Keep colour names under ${limits.productColorName.max} characters.`; break; }
    if (colorNames.has(name.toLowerCase())) { colorError = `"${name}" is listed twice. Colour names must be unique.`; break; }
    if (!/^#[0-9a-f]{6}$/i.test(option.hex)) { colorError = `Pick a swatch for ${name}.`; break; }
    const badImage = (option.images || []).find((image) => !isHttpUrl(image) && !image.startsWith("data:image/jpeg;base64,"));
    if (badImage) { colorError = `Each ${name} image must be a full https:// link or an uploaded photo.`; break; }
    colorNames.add(name.toLowerCase());
  }

  let sizeError = "";
  if (values.sizes.length > limits.productSizesMax) sizeError = `Add at most ${limits.productSizesMax} sizes.`;
  else if (values.sizes.some((size) => size.length > limits.productSizeName.max)) sizeError = `Keep each size under ${limits.productSizeName.max} characters.`;
  else if (new Set(values.sizes.map((size) => size.toLowerCase())).size !== values.sizes.length) sizeError = "Each size should appear only once.";

  const image = text(values.image);
  return {
    name: lengthRule(values.name, "product name", limits.productName, true),
    category: lengthRule(values.category, "category", limits.productCategory, true),
    price: priceError,
    stockQuantity: stockError,
    description: lengthRule(values.description, "description", limits.productDescription, true),
    image: image && !isHttpUrl(image) && !image.startsWith("data:image/jpeg;base64,")
      ? "Enter a full image link starting with https://"
      : "",
    gallery: values.galleryUrls.some((url) => !isHttpUrl(url))
      ? "Each gallery line must be a full link starting with https://"
      : "",
    colors: colorError,
    sizes: sizeError,
    tag: text(values.tag).length > limits.productTag.max ? `Keep the label under ${limits.productTag.max} characters.` : "",
  };
}

// ---------- Admin: orders, delivery team, users ----------

export type OrderUpdateFields = "status" | "driverId" | "trackingNumber";

export function validateOrderUpdate(values: {
  status: string; driverId: string; trackingNumber: string;
}): FieldErrors<OrderUpdateFields> {
  const tracking = text(values.trackingNumber);
  return {
    status: ["Placed", "Processing", "Shipped"].includes(values.status) ? "" : "Choose a delivery status.",
    driverId: values.status === "Shipped" && !values.driverId
      ? "Assign a delivery person before marking the order shipped."
      : "",
    trackingNumber: tracking.length > limits.trackingNumber.max
      ? `Keep the tracking number under ${limits.trackingNumber.max} characters.`
      : tracking && !/^[A-Za-z0-9 _/#-]+$/.test(tracking)
        ? "Use letters, numbers, spaces, - _ / # only."
        : "",
  };
}

export type DeliveryAccountFields = "name" | "email" | "phone" | "password";
export function validateDeliveryAccount(values: {
  name: string; email: string; phone: string; password: string;
}): FieldErrors<DeliveryAccountFields> {
  return {
    name: validatePersonName(values.name, "full name"),
    email: validateEmail(values.email),
    phone: validatePhone(values.phone),
    password: validateNewPassword(values.password, "temporary password"),
  };
}

export type AdminUserFields = "name" | "roles";
export function validateAdminUser(values: { name: string; roles: string[] }): FieldErrors<AdminUserFields> {
  return {
    name: validatePersonName(values.name, "display name"),
    roles: values.roles.length ? "" : "Give the account at least one access role.",
  };
}

export type GiftReopenFields = "phone" | "password";
export function validateGiftReopen(values: { phone: string; password: string }): FieldErrors<GiftReopenFields> {
  return {
    phone: validatePhone(values.phone, "phone number"),
    password: validateGiftPasswordEntry(values.password),
  };
}
