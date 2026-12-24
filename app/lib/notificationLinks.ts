// Where a notification leads when it is clicked: the page (and tab, and order) it is about.
// Each page that lists notifications reads these addresses (?tab=…, ?order=…) to open the right place.

export type NotificationTarget = { eventType?: string | null; orderId?: string | null };
export type NotificationPlace = "customer" | "admin" | "shop_owner" | "service_owner" | "delivery";

const shopTabs: Record<string, string> = {
  shop_sale: "dashboard", shop_rated: "dashboard", owner_warned: "dashboard", account_status: "dashboard", owner_updated: "dashboard",
  product_reviewed: "products", product_hidden: "products", product_sold_out: "products", fees_changed: "products",
  package_reviewed: "packages",
  shop_page_cleared: "page",
  withdrawal_decided: "money", withdrawal_requested: "money",
  documents_reviewed: "papers",
};

const serviceTabs: Record<string, string> = {
  service_booked: "bookings", service_gift_arrived: "bookings", service_done: "bookings", service_rated: "bookings",
  owner_warned: "bookings", account_status: "bookings", owner_updated: "bookings",
  service_reviewed: "services", service_hidden: "services", rating_hidden: "services", fees_changed: "services",
  service_page_cleared: "page",
  withdrawal_decided: "money", withdrawal_requested: "money",
  documents_reviewed: "papers",
};

const adminTabs: Record<string, string> = {
  package_submitted: "shop-owners", owner_sale_saved: "holiday-sale",
  product_submitted: "shop-owners", shop_documents_submitted: "shop-owners", shop_policy_agreed: "shop-owners",
  shop_id_flagged: "shop-owners", shop_sold_out: "shop-owners",
  service_submitted: "services", service_documents_submitted: "services", service_policy_agreed: "services", service_id_flagged: "services",
  shop_withdrawal_requested: "withdrawals", service_withdrawal_requested: "withdrawals", withdrawal_requested: "withdrawals",
  shop_rating_low: "reports", service_rating_low: "reports", owner_reported: "reports",
  documents_submitted: "shop-owners",
  support_message: "support",
  dealer_applied: "dealers", dealer_withdrawal_requested: "dealers",
};

/** The address a notification opens, as seen from one part of the site. */
export function notificationLink(item: NotificationTarget, place: NotificationPlace): string {
  const event = item.eventType || "";
  const order = item.orderId ? `order=${encodeURIComponent(item.orderId)}` : "";
  // A message from Mesob is read in full on the notifications page, whoever got it.
  if (event === "mesob_message") return "/account/notifications";
  // New products and sales: the shop.
  if (event === "shop_news") return "/";
  // A date to remember: find a gift.
  if (event === "date_reminder") return "/#shop";
  // A reward for inviting a friend: where the reward codes are.
  if (event === "referral_reward") return "/account/invite";
  switch (place) {
    case "customer":
      if (event === "gift_replied") return "/account/messages";
      if (event === "support_reply") return "/support";
      // A dealer's news, and their own withdrawals (owners see theirs in their dashboard).
      if (event === "dealer_decided" || event === "dealer_sale") return "/dealer";
      if (event === "withdrawal_decided" || event === "withdrawal_requested") return "/dealer?tab=money";
      if (event === "holiday_sale") return "/";
      if (event === "password_reset") return "/account/security";
      if (event === "account_status") return "/account/profile";
      if (event === "admin_access") return "/admin";
      if (event === "delivery_access") return "/delivery";
      return order ? `/account/orders?${order}` : "/account/orders";
    case "admin": {
      if (event === "password_reset") return "/account/security";
      const tab = adminTabs[event];
      if (tab) return `/admin?tab=${tab}`;
      return order ? `/admin?tab=orders&${order}` : "/admin";
    }
    case "shop_owner":
      if (event === "password_reset") return "/account/security";
      return `/shop-owner?tab=${shopTabs[event] || "dashboard"}`;
    case "service_owner":
      if (event === "password_reset") return "/account/security";
      return `/service-owner?tab=${serviceTabs[event] || "bookings"}`;
    case "delivery":
      if (event === "password_reset") return "/account/security";
      return "/delivery";
  }
}

/** Which part of the site a notification belongs to, for someone with these roles. */
export function notificationPlace(item: NotificationTarget & { forRole?: string | null }, roles: readonly string[]): NotificationPlace {
  const event = item.eventType || "";
  if (item.forRole === "admin" || item.forRole === "delivery") return item.forRole;
  // Support answers are read on /support, whoever wrote.
  if (event === "support_reply" || event === "dealer_decided" || event === "dealer_sale") return "customer";
  if (roles.includes("shop_owner") && event in shopTabs) return "shop_owner";
  if (roles.includes("service_owner") && event in serviceTabs) return "service_owner";
  if (roles.includes("customer")) return "customer";
  if (roles.includes("admin")) return "admin";
  if (roles.includes("service_owner")) return "service_owner";
  if (roles.includes("shop_owner")) return "shop_owner";
  return "delivery";
}
