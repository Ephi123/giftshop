import { productMediaLimits } from "../productMedia";

export const productMediaTypes = { gif: "image/gif", mp4: "video/mp4", webm: "video/webm" } as const;
export type ProductMediaExtension = keyof typeof productMediaTypes;

/** What the file really is, from its contents: the name and type a browser sends can be wrong. */
export function checkProductMedia(data: Buffer): { extension: ProductMediaExtension } | { error: string } {
  const megabytes = (bytes: number) => Math.round(bytes / 1024 / 1024);
  if (/^GIF8[79]a$/.test(data.toString("latin1", 0, 6))) {
    return data.length > productMediaLimits.gifBytes
      ? { error: `GIFs can be up to ${megabytes(productMediaLimits.gifBytes)} MB. A short video is usually much smaller.` }
      : { extension: "gif" };
  }
  const isMp4 = data.toString("latin1", 4, 8) === "ftyp";
  const isWebm = data.length > 4 && data.readUInt32BE(0) === 0x1a45dfa3;
  if (!isMp4 && !isWebm) return { error: "Upload a GIF, or an MP4, MOV or WebM video." };
  if (data.length > productMediaLimits.videoBytes) {
    return { error: `Videos can be up to ${megabytes(productMediaLimits.videoBytes)} MB. Choose a shorter one.` };
  }
  // iPhones can record HEVC, which many Android phones and computers can't play.
  if (isMp4 && !data.includes("avc1") && (data.includes("hvc1") || data.includes("hev1"))) {
    return { error: "This iPhone video (HEVC) won't play on every phone. On the iPhone choose Settings → Camera → Formats → Most Compatible and record it again." };
  }
  return { extension: isMp4 ? "mp4" : "webm" };
}
