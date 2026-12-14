import { requireServiceOwner } from "../../../../../lib/server/serviceOwnerAccess";
import { ownerMoneyRoutes } from "../../../../../lib/server/withdrawals";

// The bill Mesbo attached when it sent the service owner's money.
export const { receipt: GET } = ownerMoneyRoutes("service", requireServiceOwner);
