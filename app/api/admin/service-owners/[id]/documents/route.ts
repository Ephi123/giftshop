import { adminPapersRoutes } from "../../../../../lib/server/papersRoutes";

// Admin → Services: open a service owner's paper (?kind=licence or national_id), and accept
// their papers or send them back with a reason.
export const { GET, PATCH } = adminPapersRoutes("service");
