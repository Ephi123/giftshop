// What /api/orders/[id]/tracking returns: shared by the API and the tracking view.

export type TrackingStepKey =
  | "placed" | "paid" | "assigned" | "accepted" | "locationConfirmed"
  | "nearby" | "arrived" | "delivered" | "opened" | "thanked";

export type OrderTracking = {
  orderNumber: string;
  status: string;
  /** Accepted by the delivery person and on its way (not delivered yet). */
  live: boolean;
  steps: { key: TrackingStepKey; at: string | null }[];
  recipientName: string;
  destination: { latitude: number; longitude: number } | null;
  /** The delivery person's last position, only while live and if it's recent. */
  position: { latitude: number; longitude: number; accuracy: number | null; updatedAt: string } | null;
  distanceMeters: number | null;
  driver: { name: string; phone: string | null } | null;
};

export function isOrderTracking(value: unknown): value is OrderTracking {
  if (typeof value !== "object" || value === null) return false;
  const tracking = value as Record<string, unknown>;
  return typeof tracking.orderNumber === "string" && Array.isArray(tracking.steps) && typeof tracking.live === "boolean";
}
