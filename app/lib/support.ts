// Customer support: anyone signed in writes to Mesob (/support); the support team answers in
// Admin → Support. The team is every full admin and every admin given "Customer support".

export const supportLimits = {
  subject: { min: 2, max: 120 },
  message: { min: 1, max: 2000 },
  /** New conversations one person may start in a day. */
  perDay: 5,
} as const;

export type SupportMessage = {
  id: string;
  fromSupport: boolean;
  /** The customer's name, or the team member's first name. */
  senderName: string;
  body: string;
  createdAt: string;
};

export type SupportConversation = {
  id: string;
  subject: string;
  status: "open" | "closed";
  /** Whose turn it is. */
  waitingOn: "support" | "customer";
  order: { id: string; number: string } | null;
  createdAt: string;
  updatedAt: string;
  lastMessage: string;
  /** For the customer: an answer they haven't seen. */
  unread: boolean;
};

export type SupportConversationDetail = SupportConversation & { messages: SupportMessage[] };

export type StaffConversation = SupportConversation & {
  customer: { id: string; name: string; email: string | null; phone: string | null; roles: string[] };
  assignedTo: { id: string; name: string } | null;
};

export type StaffConversationDetail = StaffConversation & {
  messages: SupportMessage[];
  /** The customer's latest orders, to help answer. */
  orders: { id: string; number: string; status: string; paymentStatus: string; placedAt: string }[];
};

export type SupportTeamMember = { id: string; name: string };

/** Admin → Support's lists. */
export const supportViews = ["waiting", "mine", "open", "closed"] as const;
export type SupportView = (typeof supportViews)[number];
export const isSupportView = (value: unknown): value is SupportView => supportViews.includes(value as SupportView);

export type SupportCounts = Record<Exclude<SupportView, "closed">, number>;

const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

/** A message: trimmed, kept to its lines, within the limits. */
export function checkSupportText(value: unknown): { body: string } | { error: string } {
  const body = typeof value === "string" ? value.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (body.length < supportLimits.message.min) return { error: "Write your message." };
  if (body.length > supportLimits.message.max) return { error: `Keep the message under ${supportLimits.message.max} characters.` };
  return { body };
}

/** A new conversation: what it is about, the first message, and maybe one of the customer's orders. */
export function checkNewConversation(value: unknown): { subject: string; body: string; orderId: string | null } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const subject = typeof raw.subject === "string" ? raw.subject.replace(/\s+/g, " ").trim() : "";
  if (subject.length < supportLimits.subject.min) return { error: "Say in a few words what it is about." };
  if (subject.length > supportLimits.subject.max) return { error: `Keep the subject under ${supportLimits.subject.max} characters.` };
  const text = checkSupportText(raw.message);
  if ("error" in text) return text;
  if (raw.orderId !== undefined && raw.orderId !== null && raw.orderId !== "" && !isUuid(raw.orderId)) return { error: "Choose the order again." };
  return { subject, body: text.body, orderId: isUuid(raw.orderId) ? raw.orderId : null };
}
