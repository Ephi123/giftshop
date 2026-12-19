import { requireServiceOwner as requireOwner } from "../../../../lib/server/serviceOwnerAccess";
import { ownerCodeRoutes } from "../../../../lib/server/dealerRoutes";

// Turns one of this owner's promo codes on or off.
export const PATCH = ownerCodeRoutes("service", requireOwner).one;
