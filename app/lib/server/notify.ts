import type { Pool, PoolClient } from "pg";
import { getDb } from "./db";

// Notifications: one line each, in the bell of whoever they are for. Admin news goes to every
// admin whose access covers it (see adminEventAreas in app/lib/notificationAreas.ts).

type Db = Pool | PoolClient;

/** Tells one person. */
export async function notifyUser(userId: string, eventType: string, message: string, db: Db = getDb(), orderId: string | null = null) {
  await db.query(
    "INSERT INTO user_notifications (recipient_user_id, order_id, event_type, message) VALUES ($1, $2, $3, $4)",
    [userId, orderId, eventType, message],
  );
}

/** Tells the admins. */
export async function notifyAdmins(eventType: string, message: string, db: Db = getDb(), orderId: string | null = null) {
  await db.query(
    "INSERT INTO user_notifications (recipient_role, order_id, event_type, message) VALUES ('admin', $1, $2, $3)",
    [orderId, eventType, message],
  );
}

/** Tells every shop owner or every service owner whose account is on. */
export async function notifyOwners(kind: "shop" | "service", eventType: string, message: string, db: Db = getDb()) {
  await db.query(
    `INSERT INTO user_notifications (recipient_user_id, event_type, message)
     SELECT user_id, $1, $2 FROM ${kind === "shop" ? "shop_owner_profiles" : "service_owner_profiles"} WHERE active`,
    [eventType, message],
  );
}
