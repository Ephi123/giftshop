import { requireDealer } from "../../../lib/server/dealerRoutes";
import { ownerMoneyRoutes } from "../../../lib/server/withdrawals";

// A dealer's money: what they earned from orders with their code, and taking it out.
export const { GET, POST } = ownerMoneyRoutes("dealer", requireDealer);
