import { policyRoutes } from "../../../lib/server/sellerPolicy";
import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";

// The service owner agrees to Mesbo's seller policy before using their page.
export const { GET, POST } = policyRoutes("service", requireServiceOwner);
