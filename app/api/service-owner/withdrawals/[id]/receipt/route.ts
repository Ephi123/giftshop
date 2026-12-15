import { requireServiceOwner } from "../../../../../lib/server/serviceOwnerAccess";
import { ownerMoneyRoutes } from "../../../../../lib/server/withdrawals";

// The bill Mesob attached when it sent the service owner's money.
export const { receipt: GET } = ownerMoneyRoutes("service", requireServiceOwner);
