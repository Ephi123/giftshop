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
  /** Days since the first sale (the base for "lift"). */
  sellingDays: number;
};

export function isSalesAnalytics(value: unknown): value is SalesAnalytics {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return Array.isArray(data.series) && Array.isArray(data.categories) && Array.isArray(data.holidays);
}
