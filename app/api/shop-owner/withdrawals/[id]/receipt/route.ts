import { requireShopOwner } from "../../../../../lib/server/shopOwners";
import { ownerMoneyRoutes } from "../../../../../lib/server/withdrawals";

// The bill Mesbo attached when it sent the shop owner's money.
export const { receipt: GET } = ownerMoneyRoutes("shop", requireShopOwner);
