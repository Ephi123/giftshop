// Where people land after signing up or in.

/** The dashboard someone works in, or null for customers. With several roles, the first wins. */
export function dashboardFor(roles: readonly string[]): string | null {
  if (roles.includes("admin")) return "/admin";
  if (roles.includes("delivery")) return "/delivery";
  if (roles.includes("shop_owner")) return "/shop-owner";
  if (roles.includes("service_owner")) return "/service-owner";
  return null;
}

/**
 * The page to open after signing in. search is the account page's query: ?return= brings
 * people back to what they were doing (checkout, a gift, a dashboard), and ?order= is the
 * QR code printed on an order. Otherwise staff go to their dashboard, customers to the shop.
 */
export function afterSignIn(search: string, roles: readonly string[]): string {
  const query = new URLSearchParams(search);
  const returnTo = query.get("return");
  if (returnTo === "checkout") return "/?checkout=1";
  if (returnTo && ["/delivery", "/service-owner", "/shop-owner", "/account/messages", "/account/notifications", "/support", "/dealer"].includes(returnTo)) return returnTo;
  if (returnTo && /^\/gift\/[\w-]+$/.test(returnTo)) return returnTo;
  const order = query.get("order");
  const dashboard = dashboardFor(roles);
  if (order && dashboard === "/admin") return `/admin?tab=orders&order=${encodeURIComponent(order)}`;
  // A delivery person scanning the tracking QR on a parcel: straight to that delivery's map.
  if (order && dashboard === "/delivery") return `/delivery?order=${encodeURIComponent(order)}`;
  if (dashboard) return dashboard;
  return order ? `/account/orders?order=${encodeURIComponent(order)}` : "/";
}
