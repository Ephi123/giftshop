import { requireShopOwner } from "../../../lib/server/shopOwners";
import { ownerMoneyRoutes } from "../../../lib/server/withdrawals";

// A shop owner's money: the balance, what they took out, and asking for more.
export const { GET, POST } = ownerMoneyRoutes("shop", requireShopOwner);
