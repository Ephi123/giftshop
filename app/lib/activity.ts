// Admin → Activity: what everyone on Mesob did, newest first (only the super admin sees it).

export const activityGroups = ["team", "delivery", "shop", "service", "dealer", "customer"] as const;
export type ActivityGroup = (typeof activityGroups)[number];

export const activityGroupLabels: Record<ActivityGroup, string> = {
  team: "Admins & support",
  delivery: "Delivery",
  shop: "Shop owners",
  service: "Service owners",
  dealer: "Dealers",
  customer: "Customers",
};

export type ActivityItem = {
  id: string;
  at: string;
  group: ActivityGroup;
  personId: string | null;
  personName: string;
  /** What they did, already in words, e.g. "marked order …1A2B delivered". */
  action: string;
  /** The admin tab where it can be looked at. */
  tab: string | null;
};

export type ActivityPage = {
  items: ActivityItem[];
  /** Pass as ?before= for the next, older page; null at the end. */
  next: string | null;
  /** Last 24 hours, per group. */
  today: Record<ActivityGroup, number>;
  /** When filtering by one person. */
  person: { id: string; name: string } | null;
};

export const isActivityGroup = (value: unknown): value is ActivityGroup => activityGroups.includes(value as ActivityGroup);
