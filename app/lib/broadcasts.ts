// Messages from Mesob: a super admin writes to everyone, or to some groups. Each person gets one
// notification (bell, email, Telegram), whatever groups they are in.

export const broadcastAudiences = ["customers", "team", "delivery", "shop_owners", "service_owners", "dealers"] as const;
export type BroadcastAudience = (typeof broadcastAudiences)[number];

export const audienceNames: Record<BroadcastAudience, string> = {
  customers: "Customers",
  team: "Admins and support team",
  delivery: "Delivery people",
  shop_owners: "Shop owners",
  service_owners: "Service owners",
  dealers: "Dealers",
};

/** perDay: messages to groups; peoplePerDay: messages to particular people; people: in one message. */
export const broadcastLimits = { message: 1000, perDay: 20, peoplePerDay: 100, people: 20 } as const;

/** Every message shows as from Mesob, not from the admin who wrote it. */
export const fromMesob = (message: string) => `📣 Mesob: ${message}`;
export const fromMesobAm = (message: string) => `📣 መሶብ፦ ${message}`;

/** Someone a message can go to, as the search shows them. */
export type MessagePerson = { id: string; name: string; contact: string | null; roles: string[] };

export type Broadcast = {
  id: string;
  audiences: BroadcastAudience[];
  message: string;
  messageAm: string | null;
  recipients: number;
  /** Names of the particular people it went to, when it went to people rather than groups. */
  people: string[] | null;
  sentBy: string | null;
  createdAt: string;
};

export const isAudience = (value: unknown): value is BroadcastAudience => broadcastAudiences.includes(value as BroadcastAudience);
