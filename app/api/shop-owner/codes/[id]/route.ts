import { requireShopOwner as requireOwner } from "../../../../lib/server/shopOwners";
import { ownerCodeRoutes } from "../../../../lib/server/dealerRoutes";

// Turns one of this owner's promo codes on or off.
export const PATCH = ownerCodeRoutes("shop", requireOwner).one;
