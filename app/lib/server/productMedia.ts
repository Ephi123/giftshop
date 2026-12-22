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
  // The length, read from the file itself (a phone can say anything). When a file doesn't
  // tell, the size limit still applies.
  const seconds = isMp4 ? mp4Seconds(data) : webmSeconds(data);
  if (seconds !== null && seconds > productMediaLimits.videoSeconds + 0.5) {
    return { error: `This video is ${Math.round(seconds)} seconds long. Videos can be up to ${productMediaLimits.videoSeconds} seconds.` };
  }
  return { extension: isMp4 ? "mp4" : "webm" };
}

/** An MP4's or MOV's length from its "mvhd" box; null when it can't be read. */
export function mp4Seconds(data: Buffer): number | null {
  let at = data.indexOf("mvhd", 0, "latin1");
  while (at >= 4) {
    const version = data[at + 4];
    const body = at + 8;
    try {
      const scale = version === 1 ? data.readUInt32BE(body + 16) : data.readUInt32BE(body + 8);
      const length = version === 1 ? Number(data.readBigUInt64BE(body + 20)) : data.readUInt32BE(body + 12);
      if ((version === 0 || version === 1) && scale > 0) return length / scale;
    } catch {
      return null;
    }
    at = data.indexOf("mvhd", at + 4, "latin1");
  }
  return null;
}

/** A WebM's length from its Segment Info (Duration × TimecodeScale); null when it can't be read. */
export function webmSeconds(data: Buffer): number | null {
  const head = data.subarray(0, Math.min(data.length, 256 * 1024));
  let scale = 1_000_000;
  const scaleAt = head.indexOf(Buffer.from([0x2a, 0xd7, 0xb1]));
  if (scaleAt >= 0) {
    const size = head[scaleAt + 3] & 0x7f;
    if (head[scaleAt + 3] & 0x80 && size >= 1 && size <= 6) scale = head.readUIntBE(scaleAt + 4, size);
  }
  for (let at = head.indexOf(Buffer.from([0x44, 0x89])); at >= 0; at = head.indexOf(Buffer.from([0x44, 0x89]), at + 1)) {
    const size = head[at + 2];
    if (size === 0x88 && at + 11 <= head.length) return (head.readDoubleBE(at + 3) * scale) / 1e9;
    if (size === 0x84 && at + 7 <= head.length) return (head.readFloatBE(at + 3) * scale) / 1e9;
  }
  return null;
}
