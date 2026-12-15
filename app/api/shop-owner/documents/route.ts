import { ownerPapersRoutes } from "../../../lib/server/papersRoutes";
import { requireShopOwner } from "../../../lib/server/shopOwners";

// A shop owner's papers: their business licence and national ID. Mesob checks them before
// the owner can add products, and before customers can buy any of them.
export const { GET, PUT } = ownerPapersRoutes("shop", requireShopOwner);
