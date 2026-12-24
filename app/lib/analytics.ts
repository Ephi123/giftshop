import type { HolidayKey } from "./holidays";

// What /api/admin/analytics returns, shared by the API and Admin → Sales.

export const analyticsRanges = ["30", "90", "365", "all"] as const;
export type AnalyticsRange = (typeof analyticsRanges)[number];

export type SalesPoint = { date: string; items: number; orders: number; revenue: number };

export type SalesAnalytics = {
  range: AnalyticsRange;
  from: string;
  to: string;
  /** Daily points for 30/90 days; weekly (Monday start) for longer ranges. */
  granularity: "day" | "week";
  series: SalesPoint[];
  totals: { items: number; orders: number; revenue: number };
  soldOut: { count: number; names: string[] };
  categories: { name: string; items: number; revenue: number }[];
  /** All time: sales in the week up to each holiday, added up over the years. */
  holidays: {
    key: HolidayKey;
    items: number;
    orders: number;
    revenue: number;
    /** Items per day in those weeks ÷ items per day overall (1.0 = a normal week). */
    lift: number | null;
    occurrences: { date: string; items: number }[];
  }[];
  audience: SalesAudience;
  /** Days since the first sale (the base for "lift"). */
  sellingDays: number;
};

export function isSalesAnalytics(value: unknown): value is SalesAnalytics {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return Array.isArray(data.series) && Array.isArray(data.categories) && Array.isArray(data.holidays);
}

/** One row of a breakdown: orders, products sold and sales (birr). buyers: distinct customers. */
export type AudienceRow = { key: string; orders: number; items: number; revenue: number; buyers: number };

/** Who buys, where, what and when, for the range chosen (Admin → Sales). */
export type SalesAudience = {
  /** Where gifts are sent: the delivery city (services: the service's city). */
  cities: AudienceRow[];
  /** Where buyers are: the country they ordered from (ISO code, "" not known). */
  countries: AudienceRow[];
  /** Best-selling products, services and packages by sales. */
  products: (AudienceRow & { category: string })[];
  /** 0 = Sunday … 6 = Saturday, Addis Ababa time. */
  weekdays: AudienceRow[];
  /** 0–23, Addis Ababa time. */
  hours: AudienceRow[];
  /** female, male, unknown (not given). */
  sexes: AudienceRow[];
  /** The age groups of customerAbout, then "unknown". */
  ages: AudienceRow[];
  /** What each group buys most: by sex and by age group, the top category. */
  favourites: { group: string; category: string; share: number }[];
  customers: {
    buyers: number;
    /** First order ever in this range. */
    newBuyers: number;
    /** Bought in this range and before it. */
    returning: number;
    /** Of everyone who has ever bought, the share with 2 or more orders. */
    repeatShare: number;
    /** Buyers ordering from outside Ethiopia in this range. */
    abroad: number;
    /** Share of buyers in this range who told their sex or age. */
    told: number;
    /** Signed-up customers who never bought (all time). */
    neverBought: number;
  };
  /** Plain sentences on what the figures suggest. */
  insights: string[];
};
