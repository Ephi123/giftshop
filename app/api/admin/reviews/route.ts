import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/access";
import { cityLimitOf } from "../../../lib/server/adminCities";
import { ensureSchema } from "../../../lib/server/db";
import { listReviews, type ReviewFilter } from "../../../lib/server/reviewsAdmin";

const filters: ReviewFilter[] = ["all", "low", "photos", "hidden"];

// Admin → Reviews: the latest product reviews, with their photos.
export async function GET(request: Request) {
  const access = await requireAdmin("catalog");
  if (!access.ok) return access.response;
  const asked = new URL(request.url).searchParams.get("show") as ReviewFilter | null;
  await ensureSchema();
  return NextResponse.json(await listReviews(asked && filters.includes(asked) ? asked : "all", cityLimitOf(access.session)));
}
