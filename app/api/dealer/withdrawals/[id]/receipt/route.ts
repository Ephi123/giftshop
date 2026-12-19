import { requireDealer } from "../../../../../lib/server/dealerRoutes";
import { ownerMoneyRoutes } from "../../../../../lib/server/withdrawals";

// The bill of a withdrawal Mesob sent to this dealer.
export const GET = ownerMoneyRoutes("dealer", requireDealer).receipt;
