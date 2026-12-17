import { answerRemoveSale, answerSaveSale } from "../../../lib/server/ownSales";
import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";

// A service owner's own sale on their services.

export async function PUT(request: Request) {
  const access = await requireServiceOwner();
  return access.ok ? answerSaveSale(request, access.ownerId, "service") : access.response;
}

export async function DELETE() {
  const access = await requireServiceOwner();
  return access.ok ? answerRemoveSale(access.ownerId, "service") : access.response;
}
