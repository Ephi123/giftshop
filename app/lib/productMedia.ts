// Product (and service) pictures can be photos, GIFs or short videos (up to 45 seconds). Photos are compressed and kept
// with the product. GIFs and videos are uploaded as files of their own (compressing
// would stop a GIF moving), and the product only holds their address.

export const productMediaLimits = {
  gifBytes: 8 * 1024 * 1024,
  videoBytes: 40 * 1024 * 1024,
  videoSeconds: 45,
};

const uploadedFile = /^\/api\/product-media\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(gif|mp4|webm)$/;

/** A GIF or video uploaded in the admin. */
export const isUploadedFile = (source: string) => uploadedFile.test(source);

/** A photo uploaded earlier and kept in cloud storage (Cloudflare R2): <folder>/<uuid>.<ext>. */
const storedPhoto = /^https:\/\/[^\s"'<>]+\/(products|packages|services|profiles)\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/i;
export const isStoredPhoto = (source: string) => storedPhoto.test(source);

/** Anything uploaded from the admin's device, as opposed to a web link. */
export const isUploadedMedia = (source: string) => source.startsWith("data:image/") || isUploadedFile(source) || isStoredPhoto(source);

export const isGifSource = (source: string) => /^data:image\/gif|\.gif([?#]|$)/i.test(source.slice(0, 2000));

/** Told from the address, so photo lists need no extra field. Works for web links too. */
export function isVideoSource(source: string): boolean {
  return !source.startsWith("data:") && /\.(mp4|webm|mov|m4v)$/i.test(source.split(/[?#]/)[0]);
}
