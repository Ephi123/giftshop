import type { ActivityGroup, ActivityItem, ActivityPage } from "../activity";
import { activityGroups } from "../activity";
import { getDb } from "./db";

// Every activity on Mesob, read from what the database already records: nothing extra is logged.
// Each part gives: at, group, person_id, action, tab. Admins' own actions are those that keep who
// did them (order status changes, support answers, withdrawals sent, reports, dealers, admin access).

const short = (column: string) => `'…' || right(${column}, 4)`;
const money = (column: string) => `'ETB ' || to_char(${column}, 'FM999,999,990.00')`;
// The delivery city an order goes to, after its number (", Hawassa"), so city admins' work reads clearly.
const orderCity = (orderId: string) => `coalesce(' (' || (SELECT d.city FROM order_deliveries d WHERE d.order_id = ${orderId}) || ')', '')`;
// Someone who changed an order: delivery if they deliver and aren't an admin, else the team.
const changerGroup = (column: string) => `CASE WHEN EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = ${column} AND r.role = 'admin') THEN 'team'
  WHEN EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = ${column} AND r.role = 'delivery') THEN 'delivery' ELSE 'team' END`;

const PARTS = `
  SELECT 'o' || orders.id AS id, orders.placed_at AS at, 'customer' AS grp, orders.customer_id AS person_id,
         'placed order ' || ${short("orders.order_number")} || ' (' || ${money("orders.subtotal + orders.shipping_fee + orders.service_charge + orders.ride_fee + orders.keepsake_fee - orders.promo_discount - orders.spend_discount")} || ')' AS action, 'orders' AS tab
    FROM orders WHERE orders.payment_status IN ('paid', 'unpaid')
  UNION ALL
  SELECT 'p' || orders.id, orders.paid_at, 'customer', orders.customer_id, 'paid for order ' || ${short("orders.order_number")}, 'orders'
    FROM orders WHERE orders.paid_at IS NOT NULL
  UNION ALL
  SELECT 's' || events.id, events.created_at, ${changerGroup("events.changed_by")}, events.changed_by,
         'marked order ' || ${short("orders.order_number")} || ${orderCity("orders.id")} || ' ' || CASE events.status::text WHEN 'processing' THEN 'being prepared'
           WHEN 'shipped' THEN 'on the way' ELSE events.status::text END, 'orders'
    FROM order_status_events events JOIN orders ON orders.id = events.order_id
   WHERE events.changed_by IS NOT NULL AND events.previous_status IS NOT NULL AND (events.note IS NULL OR events.note NOT LIKE 'driver:%')
  UNION ALL
  SELECT 'g' || events.id, events.created_at, 'team', events.changed_by,
         'gave order ' || ${short("orders.order_number")} || ${orderCity("orders.id")} || ' to ' || coalesce(driver.display_name, 'a delivery person'), 'orders'
    FROM order_status_events events JOIN orders ON orders.id = events.order_id
    LEFT JOIN app_users driver ON driver.id::text = substr(events.note, 8)
   WHERE events.changed_by IS NOT NULL AND events.note LIKE 'driver:%'
  UNION ALL
  SELECT 'a' || orders.id, orders.delivery_accepted_at, 'delivery', orders.delivery_person_id, 'accepted to deliver order ' || ${short("orders.order_number")}, 'orders'
    FROM orders WHERE orders.delivery_accepted_at IS NOT NULL AND orders.delivery_person_id IS NOT NULL
  UNION ALL
  SELECT 'r' || orders.id, orders.driver_arrived_at, 'delivery', orders.delivery_person_id, 'arrived with order ' || ${short("orders.order_number")}, 'orders'
    FROM orders WHERE orders.driver_arrived_at IS NOT NULL AND orders.delivery_person_id IS NOT NULL
  UNION ALL
  SELECT 'm' || messages.id, messages.created_at, CASE WHEN messages.from_support THEN 'team' ELSE 'customer' END, messages.sender_id,
         CASE WHEN messages.from_support THEN 'answered “' ELSE 'wrote to support: “' END || conversations.subject || '”', 'support'
    FROM support_messages messages JOIN support_conversations conversations ON conversations.id = messages.conversation_id
  UNION ALL
  SELECT 'w' || w.id, w.created_at, w.kind, w.owner_id, 'asked to withdraw ' || ${money("w.amount")}, CASE w.kind WHEN 'dealer' THEN 'dealers' ELSE 'withdrawals' END
    FROM shop_withdrawals w
  UNION ALL
  SELECT 'x' || w.id, w.decided_at, 'team', w.decided_by,
         CASE w.status WHEN 'paid' THEN 'sent ' ELSE 'refused ' END || ${money("w.amount")} || ' to ' || coalesce(owner.display_name, 'an owner'),
         CASE w.kind WHEN 'dealer' THEN 'dealers' ELSE 'withdrawals' END
    FROM shop_withdrawals w LEFT JOIN app_users owner ON owner.id = w.owner_id WHERE w.decided_at IS NOT NULL
  UNION ALL
  SELECT 'q' || reports.id, reports.created_at, 'customer', reports.reporter_id, 'reported ' || reports.business_name, 'reports'
    FROM owner_reports reports
  UNION ALL
  SELECT 'y' || reports.id, reports.decided_at, 'team', reports.decided_by,
         'closed the report on ' || reports.business_name || CASE WHEN reports.action IN ('warned', 'hidden', 'suspended') THEN ' (' || reports.action || ')' ELSE '' END, 'reports'
    FROM owner_reports reports WHERE reports.decided_at IS NOT NULL
  UNION ALL
  SELECT 'mb' || broadcasts.id, broadcasts.created_at, 'team', broadcasts.sent_by,
         'sent a message to ' || COALESCE((SELECT string_agg(person.display_name, ', ' ORDER BY person.display_name) FROM app_users person
                                            WHERE person.id = ANY(broadcasts.people)), broadcasts.recipients || ' people')
         || ': “' || left(broadcasts.message, 60) || '”', 'messages'
    FROM admin_broadcasts broadcasts
  UNION ALL
  SELECT 'd' || dealers.user_id, dealers.applied_at, 'dealer', dealers.user_id, 'applied to be a dealer', 'dealers'
    FROM dealer_profiles dealers
  UNION ALL
  SELECT 'e' || dealers.user_id, dealers.decided_at, 'team', dealers.decided_by,
         CASE dealers.status WHEN 'approved' THEN 'approved dealer ' WHEN 'refused' THEN 'refused dealer ' ELSE 'stopped dealer ' END || coalesce(person.display_name, ''), 'dealers'
    FROM dealer_profiles dealers LEFT JOIN app_users person ON person.id = dealers.user_id WHERE dealers.decided_at IS NOT NULL
  UNION ALL
  SELECT 'g' || earnings.order_id || earnings.source, earnings.created_at, 'dealer', earnings.dealer_id,
         'earned ' || ${money("earnings.amount")} || ' from order ' || ${short("orders.order_number")}, 'dealers'
    FROM dealer_earnings earnings JOIN orders ON orders.id = earnings.order_id
  UNION ALL
  SELECT 'k' || products.id, products.created_at, 'shop', products.owner_id, 'added the product “' || products.name || '”', 'shop-owners'
    FROM products WHERE products.owner_id IS NOT NULL
  UNION ALL
  SELECT 'v' || services.id, services.created_at, 'service', services.owner_id, 'added the service “' || services.name || '”', 'services'
    FROM services
  UNION ALL
  SELECT 'b' || bookings.id, bookings.completed_at, 'service', bookings.owner_id, 'finished the booking “' || bookings.service_name || '”', 'services'
    FROM service_bookings bookings WHERE bookings.completed_at IS NOT NULL AND bookings.owner_id IS NOT NULL
  UNION ALL
  SELECT 'h' || promos.id, promos.created_at, CASE promos.owner_kind WHEN 'mesob' THEN 'team' ELSE promos.owner_kind END, promos.created_by,
         'made the promo code ' || promos.code || ' (' || promos.percent || '% off)', 'dealers'
    FROM promo_codes promos
  UNION ALL
  SELECT 'n' || permissions.user_id, permissions.updated_at, 'team', permissions.updated_by,
         'changed the admin access of ' || coalesce(person.display_name, 'someone'), 'users'
    FROM admin_permissions permissions LEFT JOIN app_users person ON person.id = permissions.user_id WHERE permissions.updated_by IS NOT NULL
  UNION ALL
  SELECT 'u' || users.id, users.created_at, 'customer', users.id, 'made an account', 'users'
    FROM app_users users
`;

export async function loadActivity({ group, personId, before, limit = 50 }: { group?: ActivityGroup; personId?: string; before?: string; limit?: number }): Promise<ActivityPage> {
  const db = getDb();
  const params: unknown[] = [];
  const where: string[] = ["feed.at IS NOT NULL"];
  if (group) { params.push(group); where.push(`feed.grp = $${params.length}`); }
  if (personId) { params.push(personId); where.push(`feed.person_id = $${params.length}`); }
  if (before) { params.push(before); where.push(`feed.at < $${params.length}::timestamptz`); }
  params.push(limit + 1);
  const rows = await db.query<{ id: string; at: Date; grp: ActivityGroup; person_id: string | null; person_name: string | null; action: string; tab: string | null }>(
    `SELECT feed.id, feed.at, feed.grp, feed.person_id,
            people.display_name || coalesce((SELECT ' · ' || string_agg(c.name, ', ' ORDER BY c.name) || ' admin'
                                               FROM admin_permissions p JOIN delivery_cities c ON c.id = ANY(p.city_ids)
                                              WHERE p.user_id = feed.person_id AND feed.grp = 'team'), '') AS person_name,
            feed.action, feed.tab
       FROM (${PARTS}) feed LEFT JOIN app_users people ON people.id = feed.person_id
      WHERE ${where.join(" AND ")}
      ORDER BY feed.at DESC, feed.id
      LIMIT $${params.length}`,
    params,
  );
  const todayRows = await db.query<{ grp: ActivityGroup; count: number }>(
    `SELECT feed.grp, count(*)::int AS count FROM (${PARTS}) feed WHERE feed.at > now() - interval '24 hours' GROUP BY feed.grp`,
  );
  const today = Object.fromEntries(activityGroups.map((name) => [name, 0])) as Record<ActivityGroup, number>;
  for (const row of todayRows.rows) today[row.grp] = row.count;
  let person: ActivityPage["person"] = null;
  if (personId) {
    const found = await db.query<{ display_name: string }>("SELECT display_name FROM app_users WHERE id = $1", [personId]);
    if (found.rows[0]) person = { id: personId, name: found.rows[0].display_name };
  }
  const items: ActivityItem[] = rows.rows.slice(0, limit).map((row) => ({
    id: row.id,
    at: row.at.toISOString(),
    group: row.grp,
    personId: row.person_id,
    personName: row.person_name ?? "Someone",
    action: row.action,
    tab: row.tab,
  }));
  return { items, next: rows.rows.length > limit ? items[items.length - 1].at : null, today, person };
}
