// Admin → Sales → Owners' sales: what /api/admin/owner-sales returns.

export type OwnerSalesRange = "7" | "30" | "90" | "365" | "all";
export type OwnerSalesKind = "all" | "shop" | "service";

type Sums = { sales: number; customerPaid: number; ownerGets: number; mesbo: number };

export type OwnerSales = {
  range: OwnerSalesRange;
  kind: OwnerSalesKind;
  totals: { shop: Sums; service: Sums };
  owners: (Sums & {
    kind: "shop" | "service"; id: string; name: string; active: boolean;
    /** Right now, whatever the range: what Mesob owes them, asked for and not sent yet, sent in all, not theirs yet. */
    balance: number; waiting: number; sent: number; onTheWay: number;
  })[];
  sales: {
    kind: "shop" | "service"; id: string; orderNumber: string; at: string; ownerId: string | null; ownerName: string | null;
    item: string; quantity: number; customerPaid: number; ownerGets: number; mesbo: number;
    /** Shop: the order's status (placed … delivered). Service: booked or done. */
    state: string;
  }[];
  /** True when only the latest 300 sales are listed. */
  more: boolean;
};
