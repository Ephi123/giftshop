// What an admin may do. A full admin does everything, including giving others admin access.
// A limited admin sees only the parts of Admin they were given.

export const adminAreas = [
  { id: "orders", label: "Orders and delivery", hint: "Orders, delivery people, and the numbers at the top" },
  { id: "catalog", label: "Products and packages", hint: "Mesob's own products, packages, word and music cards" },
  { id: "services", label: "Services", hint: "Service owners, their services, papers and Mesob's fee" },
  { id: "shops", label: "Shop owners", hint: "Shop owners, their products, papers, kinds of product and payouts" },
  { id: "reports", label: "Reports", hint: "Customers' reports on owners, and what to do about them" },
  { id: "sales", label: "Sales numbers", hint: "The sales dashboard" },
  { id: "settings", label: "Shipping and holiday sale", hint: "Shipping prices, the holiday sale and announcements" },
  { id: "users", label: "Users", hint: "Customers' accounts; only a super admin can change admins" },
  { id: "support", label: "Customer support", hint: "Answering customers' messages (the support team)" },
  { id: "dealers", label: "Dealers and promo codes", hint: "Dealers' applications, their percents and payouts, and Mesob's promo codes" },
] as const;

export type AdminArea = (typeof adminAreas)[number]["id"];

export const isAdminArea = (value: unknown): value is AdminArea => adminAreas.some((area) => area.id === value);

/** The areas a request asks for, or null for a full admin; undefined when it isn't a valid choice. */
export function checkAdminAreas(value: unknown): AdminArea[] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length === 0 || !value.every(isAdminArea)) return undefined;
  return adminAreas.map((area) => area.id).filter((id) => value.includes(id));
}

type AdminUser = { roles: readonly string[]; adminAreas?: readonly string[] | null; adminCities?: readonly string[] | null };

/** The delivery cities an admin is limited to, or null for every city. */
export function adminCityLimit(user: AdminUser | null | undefined): string[] | null {
  if (!user?.roles.includes("admin") || !user.adminAreas || !user.adminCities?.length) return null;
  return [...user.adminCities];
}

/** A full admin: an admin with no limits. */
export const isFullAdmin = (user: AdminUser | null | undefined) => Boolean(user?.roles.includes("admin") && !user.adminAreas);

export function canAdmin(user: AdminUser | null | undefined, area: AdminArea) {
  if (!user?.roles.includes("admin")) return false;
  return !user.adminAreas || user.adminAreas.includes(area);
}
