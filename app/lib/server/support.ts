import type { PoolClient } from "pg";
import {
  supportLimits,
  type StaffConversation,
  type StaffConversationDetail,
  type SupportConversation,
  type SupportConversationDetail,
  type SupportCounts,
  type SupportMessage,
  type SupportTeamMember,
  type SupportView,
} from "../support";
import { getDb } from "./db";
import { notifyAdmins } from "./notify";
import { conversationInCities } from "./adminCities";

// Customer support conversations (see lib/support.ts). Customers see only their own; the team
// sees them all. The team is told when a customer writes (once per turn, not per message), and
// the customer when the team answers (also by email and Telegram, like their other news).

type Row = {
  id: string; subject: string; status: "open" | "closed"; waiting_on: "support" | "customer";
  order_id: string | null; order_number: string | null; created_at: Date; updated_at: Date;
  last_message: string | null; unread: boolean;
};

const conversationColumns = `
  conversations.id::text, conversations.subject, conversations.status, conversations.waiting_on,
  conversations.order_id::text, orders.order_number, conversations.created_at, conversations.updated_at,
  (SELECT body FROM support_messages WHERE conversation_id = conversations.id ORDER BY created_at DESC LIMIT 1) AS last_message,
  EXISTS (SELECT 1 FROM support_messages answers WHERE answers.conversation_id = conversations.id AND answers.from_support
           AND (conversations.customer_read_at IS NULL OR answers.created_at > conversations.customer_read_at)) AS unread`;

const preview = (text: string, length = 90) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text);

function mapConversation(row: Row): SupportConversation {
  return {
    id: row.id,
    subject: row.subject,
    status: row.status,
    waitingOn: row.waiting_on,
    order: row.order_id && row.order_number ? { id: row.order_id, number: row.order_number } : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    lastMessage: preview(row.last_message || "", 140),
    unread: row.unread,
  };
}

async function loadMessages(conversationId: string): Promise<SupportMessage[]> {
  const result = await getDb().query<{ id: string; from_support: boolean; body: string; created_at: Date; sender: string | null }>(
    `SELECT messages.id::text, messages.from_support, messages.body, messages.created_at, users.display_name AS sender
       FROM support_messages messages LEFT JOIN app_users users ON users.id = messages.sender_id
      WHERE messages.conversation_id = $1 ORDER BY messages.created_at, messages.id`,
    [conversationId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    fromSupport: row.from_support,
    // Customers see the team member's first name only.
    senderName: row.from_support ? (row.sender || "Mesob").trim().split(/\s+/)[0] : (row.sender || "").trim(),
    body: row.body,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

// ——— The customer's side ———

export async function listCustomerConversations(userId: string): Promise<SupportConversation[]> {
  const result = await getDb().query<Row>(
    `SELECT ${conversationColumns}
       FROM support_conversations conversations LEFT JOIN orders ON orders.id = conversations.order_id
      WHERE conversations.customer_id = $1
      ORDER BY conversations.status = 'open' DESC, conversations.updated_at DESC LIMIT 100`,
    [userId],
  );
  return result.rows.map(mapConversation);
}

/** One of the customer's conversations, marked read; null if it isn't theirs. */
export async function loadCustomerConversation(userId: string, id: string): Promise<SupportConversationDetail | null> {
  const result = await getDb().query<Row>(
    `SELECT ${conversationColumns}
       FROM support_conversations conversations LEFT JOIN orders ON orders.id = conversations.order_id
      WHERE conversations.id = $1 AND conversations.customer_id = $2`,
    [id, userId],
  );
  if (!result.rows[0]) return null;
  await getDb().query("UPDATE support_conversations SET customer_read_at = clock_timestamp() WHERE id = $1", [id]);
  return { ...mapConversation({ ...result.rows[0], unread: false }), messages: await loadMessages(id) };
}

async function customerName(db: PoolClient, userId: string): Promise<string> {
  const result = await db.query<{ display_name: string }>("SELECT display_name FROM app_users WHERE id = $1", [userId]);
  return result.rows[0]?.display_name || "A customer";
}

/** Starts a conversation. Returns its id, or an error to show. */
export async function startConversation(userId: string, input: { subject: string; body: string; orderId: string | null }): Promise<{ id: string } | { error: string; status: number }> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    // One at a time per person, so the count below holds.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('support:' || $1))", [userId]);
    const recent = await client.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM support_conversations WHERE customer_id = $1 AND created_at > now() - interval '1 day'",
      [userId],
    );
    if (recent.rows[0].count >= supportLimits.perDay) {
      await client.query("ROLLBACK");
      return { error: "You've started several conversations today. Please write in one of them, and we'll answer there.", status: 429 };
    }
    if (input.orderId) {
      const order = await client.query("SELECT 1 FROM orders WHERE id = $1 AND customer_id = $2", [input.orderId, userId]);
      if (!order.rowCount) {
        await client.query("ROLLBACK");
        return { error: "Choose the order again.", status: 400 };
      }
    }
    const created = await client.query<{ id: string }>(
      `INSERT INTO support_conversations (customer_id, subject, order_id, customer_read_at)
       VALUES ($1, $2, $3, clock_timestamp()) RETURNING id::text`,
      [userId, input.subject, input.orderId],
    );
    const id = created.rows[0].id;
    await client.query(
      "INSERT INTO support_messages (conversation_id, sender_id, from_support, body) VALUES ($1, $2, false, $3)",
      [id, userId, input.body],
    );
    await notifyAdmins("support_message", `New support message from ${await customerName(client, userId)}: "${input.subject}" — ${preview(input.body)}`, client);
    await client.query("COMMIT");
    return { id };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** The customer writes again; a closed conversation opens again. False if it isn't theirs. */
export async function addCustomerMessage(userId: string, id: string, body: string): Promise<boolean> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const before = await client.query<{ subject: string; status: string; waiting_on: string }>(
      "SELECT subject, status, waiting_on FROM support_conversations WHERE id = $1 AND customer_id = $2 FOR UPDATE",
      [id, userId],
    );
    const conversation = before.rows[0];
    if (!conversation) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      "INSERT INTO support_messages (conversation_id, sender_id, from_support, body) VALUES ($1, $2, false, $3)",
      [id, userId, body],
    );
    await client.query(
      `UPDATE support_conversations SET status = 'open', waiting_on = 'support', updated_at = clock_timestamp(), customer_read_at = clock_timestamp()
        WHERE id = $1`,
      [id],
    );
    // The team hears once per turn: when the customer answers them, or comes back to a closed one.
    if (conversation.status === "closed" || conversation.waiting_on === "customer") {
      const name = await customerName(client, userId);
      await notifyAdmins("support_message", conversation.status === "closed"
        ? `${name} wrote again in a closed support conversation: "${conversation.subject}" — ${preview(body)}`
        : `${name} answered in support: "${conversation.subject}" — ${preview(body)}`, client);
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** The customer says it's solved. */
export async function closeByCustomer(userId: string, id: string): Promise<boolean> {
  const result = await getDb().query(
    "UPDATE support_conversations SET status = 'closed' WHERE id = $1 AND customer_id = $2",
    [id, userId],
  );
  return Boolean(result.rowCount);
}

/** How many answers the customer hasn't seen, for the menu. */
export async function unreadAnswers(userId: string): Promise<number> {
  const result = await getDb().query<{ count: number }>(
    `SELECT count(*)::int AS count FROM support_conversations conversations
      WHERE conversations.customer_id = $1 AND EXISTS (
        SELECT 1 FROM support_messages answers WHERE answers.conversation_id = conversations.id AND answers.from_support
           AND (conversations.customer_read_at IS NULL OR answers.created_at > conversations.customer_read_at))`,
    [userId],
  );
  return result.rows[0].count;
}

// ——— The team's side ———

/** Full admins and admins given "Customer support", whose accounts are on. */
export async function supportTeam(): Promise<SupportTeamMember[]> {
  const result = await getDb().query<{ id: string; name: string }>(
    `SELECT users.id::text, users.display_name AS name
       FROM app_users users
       JOIN user_roles roles ON roles.user_id = users.id AND roles.role = 'admin'
       LEFT JOIN admin_permissions permissions ON permissions.user_id = users.id
      WHERE users.account_status = 'active' AND (permissions.user_id IS NULL OR 'support' = ANY(permissions.areas))
      ORDER BY users.display_name`,
  );
  return result.rows;
}

type StaffRow = Row & {
  customer_id: string; customer_name: string; customer_email: string | null; customer_phone: string | null; customer_roles: string[] | null;
  assigned_id: string | null; assigned_name: string | null;
};

const staffColumns = `${conversationColumns},
  conversations.customer_id::text, customers.display_name AS customer_name, profiles.email AS customer_email,
  profiles.phone_e164 AS customer_phone,
  (SELECT array_agg(role::text ORDER BY role) FROM user_roles WHERE user_roles.user_id = conversations.customer_id) AS customer_roles,
  conversations.assigned_to::text AS assigned_id, assigned.display_name AS assigned_name`;

const staffFrom = `
  FROM support_conversations conversations
  JOIN app_users customers ON customers.id = conversations.customer_id
  LEFT JOIN customer_profiles profiles ON profiles.user_id = conversations.customer_id
  LEFT JOIN app_users assigned ON assigned.id = conversations.assigned_to
  LEFT JOIN orders ON orders.id = conversations.order_id`;

function mapStaff(row: StaffRow): StaffConversation {
  return {
    ...mapConversation({ ...row, unread: false }),
    customer: { id: row.customer_id, name: row.customer_name, email: row.customer_email, phone: row.customer_phone, roles: row.customer_roles || [] },
    assignedTo: row.assigned_id ? { id: row.assigned_id, name: row.assigned_name || "" } : null,
  };
}

const viewFilter: Record<SupportView, string> = {
  // The team's turn, answered by nobody or by this person.
  waiting: "conversations.status = 'open' AND conversations.waiting_on = 'support' AND (conversations.assigned_to IS NULL OR conversations.assigned_to = $1)",
  mine: "conversations.status = 'open' AND conversations.assigned_to = $1",
  open: "conversations.status = 'open' AND $1::uuid IS NOT NULL",
  closed: "conversations.status = 'closed' AND $1::uuid IS NOT NULL",
};

/** cities: an admin limited to cities sees conversations about them (see conversationInCities). */
export async function listStaffConversations(staffId: string, view: SupportView, search: string, cities: string[] | null = null): Promise<StaffConversation[]> {
  const words = search.trim().toLowerCase();
  const result = await getDb().query<StaffRow>(
    `SELECT ${staffColumns} ${staffFrom}
      WHERE ${viewFilter[view]}
        AND ($2 = '' OR lower(conversations.subject || ' ' || customers.display_name || ' ' || COALESCE(profiles.email, '') || ' '
                              || COALESCE(profiles.phone_e164, '') || ' ' || COALESCE(orders.order_number, '')) LIKE '%' || $2 || '%')
        ${cities ? `AND ${conversationInCities("conversations", "$3")}` : ""}
      ORDER BY ${view === "closed" ? "conversations.updated_at DESC" : "conversations.waiting_on = 'support' DESC, conversations.updated_at"}
      LIMIT 200`,
    cities ? [staffId, words.replace(/[%_\\]/g, ""), cities] : [staffId, words.replace(/[%_\\]/g, "")],
  );
  return result.rows.map(mapStaff);
}

export async function supportCounts(staffId: string, cities: string[] | null = null): Promise<SupportCounts> {
  const result = await getDb().query<SupportCounts>(
    `SELECT count(*) FILTER (WHERE status = 'open' AND waiting_on = 'support' AND (assigned_to IS NULL OR assigned_to = $1))::int AS waiting,
            count(*) FILTER (WHERE status = 'open' AND assigned_to = $1)::int AS mine,
            count(*) FILTER (WHERE status = 'open')::int AS open
       FROM support_conversations
      ${cities ? `WHERE ${conversationInCities("support_conversations", "$2")}` : ""}`,
    cities ? [staffId, cities] : [staffId],
  );
  return result.rows[0];
}

export async function loadStaffConversation(id: string): Promise<StaffConversationDetail | null> {
  const result = await getDb().query<StaffRow>(`SELECT ${staffColumns} ${staffFrom} WHERE conversations.id = $1`, [id]);
  const row = result.rows[0];
  if (!row) return null;
  const orders = await getDb().query<{ id: string; order_number: string; status: string; payment_status: string; placed_at: Date }>(
    "SELECT id::text, order_number, status, payment_status, placed_at FROM orders WHERE customer_id = $1 ORDER BY placed_at DESC LIMIT 5",
    [row.customer_id],
  );
  return {
    ...mapStaff(row),
    messages: await loadMessages(id),
    orders: orders.rows.map((order) => ({ id: order.id, number: order.order_number, status: order.status, paymentStatus: order.payment_status, placedAt: new Date(order.placed_at).toISOString() })),
  };
}

/** A team member answers. Nobody answering it yet: it becomes theirs. The customer is told. */
export async function addStaffMessage(staffId: string, id: string, body: string): Promise<boolean> {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query<{ customer_id: string; subject: string }>(
      `UPDATE support_conversations SET status = 'open', waiting_on = 'customer', updated_at = clock_timestamp(),
              assigned_to = COALESCE(assigned_to, $2)
        WHERE id = $1 RETURNING customer_id::text, subject`,
      [id, staffId],
    );
    const conversation = updated.rows[0];
    if (!conversation) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      "INSERT INTO support_messages (conversation_id, sender_id, from_support, body) VALUES ($1, $2, true, $3)",
      [id, staffId, body],
    );
    await client.query(
      `INSERT INTO user_notifications (recipient_user_id, event_type, message, message_am) VALUES ($1, 'support_reply', $2, $3)`,
      [
        conversation.customer_id,
        `Mesob support answered "${conversation.subject}": ${preview(body)}`,
        `የመሶብ ድጋፍ ለ"${conversation.subject}" መልስ ሰጥቷል፦ ${preview(body)}`,
      ],
    );
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Who answers it ("me", a team member's id, or null for nobody) and whether it is open or closed.
 * Returns an error to show, or "" when saved.
 */
export async function updateStaffConversation(staffId: string, id: string, change: { assign?: string | null; status?: "open" | "closed" }): Promise<string> {
  let assignTo: string | null | undefined;
  if (change.assign !== undefined) {
    assignTo = change.assign === "me" ? staffId : change.assign;
    if (assignTo && !(await supportTeam()).some((member) => member.id === assignTo)) return "Choose someone on the support team.";
  }
  const result = await getDb().query(
    `UPDATE support_conversations
        SET assigned_to = CASE WHEN $2 THEN $3::uuid ELSE assigned_to END,
            status = COALESCE($4, status)
      WHERE id = $1`,
    [id, assignTo !== undefined, assignTo ?? null, change.status ?? null],
  );
  return result.rowCount ? "" : "This conversation no longer exists.";
}
