import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "../../../lib/server/access";
import { getDb } from "../../../lib/server/db";
import { isPublicFileUrl, storePhoto } from "../../../lib/server/storage";

const maxProfileImageBytes = 450_000;

export async function PATCH(request: Request) {
  const access = await requireAuthenticatedSession();
  if (!access.ok) return access.response;
  const { session } = access;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || !("name" in body) || typeof body.name !== "string") {
    return NextResponse.json({ error: "Enter a valid profile name." }, { status: 400 });
  }
  const name = body.name.trim();
  if (!name || name.length > 70) {
    return NextResponse.json({ error: "Enter a name between 1 and 70 characters." }, { status: 400 });
  }
  const hasProfileImage = "profileImage" in body;
  const profileImage = "profileImage" in body ? body.profileImage : null;
  if (hasProfileImage && profileImage !== null && typeof profileImage !== "string") {
    return NextResponse.json({ error: "Choose a valid JPEG profile picture." }, { status: 400 });
  }
  // The picture already saved in cloud storage, sent back unchanged.
  const keptPicture = typeof profileImage === "string" && isPublicFileUrl(profileImage);
  if (typeof profileImage === "string" && !keptPicture) {
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(profileImage);
    if (!match || profileImage.length > 600_000) {
      return NextResponse.json({ error: "Profile pictures must be JPEG images under 450 KB." }, { status: 400 });
    }
    const imageBytes = Buffer.from(match[1], "base64");
    if (
      imageBytes.length === 0 ||
      imageBytes.length > maxProfileImageBytes ||
      imageBytes[0] !== 0xff ||
      imageBytes[1] !== 0xd8 ||
      imageBytes[2] !== 0xff ||
      imageBytes[imageBytes.length - 2] !== 0xff ||
      imageBytes[imageBytes.length - 1] !== 0xd9
    ) {
      return NextResponse.json({ error: "The uploaded profile picture is not a valid JPEG." }, { status: 400 });
    }
  }

  try {
    const result = await getDb().query(
      `UPDATE app_users
          SET display_name = $2,
              profile_image = CASE WHEN $3::boolean THEN $4 ELSE profile_image END
        WHERE id = $1
        RETURNING display_name AS name, profile_image AS "profileImage"`,
      [session.user.id, name, hasProfileImage,
        typeof profileImage === "string" && !keptPicture ? await storePhoto(profileImage, "profiles") : profileImage],
    );
    if (!result.rowCount) {
      return NextResponse.json({ error: "Your account could not be found." }, { status: 404 });
    }
    return NextResponse.json(result.rows[0]);
  } catch {
    return NextResponse.json({ error: "Your profile name could not be updated." }, { status: 500 });
  }
}
