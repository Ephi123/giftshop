import { answerOwnPage, saveOwnPage } from "../../../lib/server/sellers";
import { requireShopOwner } from "../../../lib/server/shopOwners";

// The owner's own public page: their picture, background and description.

export async function GET() {
  const owner = await requireShopOwner();
  return owner.ok ? answerOwnPage(owner.ownerId, "shop") : owner.response;
}

export async function PUT(request: Request) {
  const owner = await requireShopOwner();
  return owner.ok ? saveOwnPage(request, owner.ownerId, "shop") : owner.response;
}
