import { ownerPapersRoutes } from "../../../lib/server/papersRoutes";
import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";

// A service owner's papers: their business licence and national ID. Mesob checks them before
// the owner can add services, and before customers can book any of them.
export const { GET, PUT } = ownerPapersRoutes("service", requireServiceOwner);
