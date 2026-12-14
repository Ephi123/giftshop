import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";
import { ownerMoneyRoutes } from "../../../lib/server/withdrawals";

// A service owner's money: from finished bookings, what they took out, and asking for more.
export const { GET, POST } = ownerMoneyRoutes("service", requireServiceOwner);
