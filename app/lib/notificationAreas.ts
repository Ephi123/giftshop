import type { AdminArea } from "./adminAccess";

// Which part of Admin each kind of admin notification belongs to. An admin with limited access
// only gets the news of their parts; order news (notifications with an order) needs "orders".
// Kinds not listed here go to every admin.

export const adminEventAreas: Record<string, readonly AdminArea[]> = {
  product_submitted: ["shops"],
  package_submitted: ["shops"],
  owner_sale_saved: ["settings"],
  shop_documents_submitted: ["shops"],
  shop_withdrawal_requested: ["shops"],
  shop_policy_agreed: ["shops"],
  shop_id_flagged: ["shops"],
  shop_rating_low: ["shops", "reports"],
  shop_sold_out: ["shops"],
  service_submitted: ["services"],
  service_documents_submitted: ["services"],
  service_withdrawal_requested: ["services"],
  service_policy_agreed: ["services"],
  service_id_flagged: ["services"],
  service_rating_low: ["services", "reports"],
  // Older ones, from before shops and services had their own kinds.
  documents_submitted: ["shops", "services"],
  withdrawal_requested: ["shops", "services"],
  owner_reported: ["reports"],
  support_message: ["support"],
  dealer_applied: ["dealers"],
  dealer_withdrawal_requested: ["dealers"],
};

/** The kinds of admin news an admin may not see, given what they may do. */
export function hiddenAdminEvents(can: (area: AdminArea) => boolean): string[] {
  return Object.entries(adminEventAreas).filter(([, areas]) => !areas.some(can)).map(([eventType]) => eventType);
}
