import { requireServiceOwner as requireOwner } from "../../../lib/server/serviceOwnerAccess";
import { ownerCodeRoutes } from "../../../lib/server/dealerRoutes";

// Dealers' share of this owner's items, and their promo codes.
export const { GET, PATCH, POST } = ownerCodeRoutes("service", requireOwner);
