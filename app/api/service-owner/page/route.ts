import { answerOwnPage, saveOwnPage } from "../../../lib/server/sellers";
import { requireServiceOwner } from "../../../lib/server/serviceOwnerAccess";

// The owner's own public page: their picture, background and description.

export async function GET() {
  const owner = await requireServiceOwner();
  return owner.ok ? answerOwnPage(owner.ownerId, "service") : owner.response;
}

export async function PUT(request: Request) {
  const owner = await requireServiceOwner();
  return owner.ok ? saveOwnPage(request, owner.ownerId, "service") : owner.response;
}
