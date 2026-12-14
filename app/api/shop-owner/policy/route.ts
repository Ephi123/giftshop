import { policyRoutes } from "../../../lib/server/sellerPolicy";
import { requireShopOwner } from "../../../lib/server/shopOwners";

// The shop owner agrees to Mesbo's seller policy before using their page.
export const { GET, POST } = policyRoutes("shop", requireShopOwner);
