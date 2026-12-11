import { readApiError } from "../components/form";
import { productMediaLimits } from "../lib/productMedia";

// Turns a file the admin picked into a picture source for a product.

const maxSourceImageBytes = 15 * 1024 * 1024;
const maxUploadedImageCharacters = 500_000;

/** A compressed photo (data URL), or the address of an uploaded GIF or video. */
export function uploadPicture(file: File): Promise<string> {
  return isMovingPicture(file) ? uploadMovingPicture(file) : compressImage(file);
}

/** GIFs and videos are uploaded as they are; photos are compressed in the browser. */
const isMovingPicture = (file: File) => file.type === "image/gif" || file.type.startsWith("video/") || /\.(gif|mp4|m4v|mov|webm)$/i.test(file.name);

/** Says what is wrong before a large upload starts. The server checks the file again. */
async function uploadMovingPicture(file: File): Promise<string> {
  const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name);
  const maxBytes = isGif ? productMediaLimits.gifBytes : productMediaLimits.videoBytes;
  if (file.size > maxBytes) throw new Error(`${file.name} is larger than ${maxBytes / 1024 / 1024} MB. Choose a ${isGif ? "smaller GIF or a short video" : "shorter video"}.`);
  if (!isGif) {
    const seconds = await videoSeconds(file);
    // Some recorders leave the length out (NaN or Infinity); the size limit still applies.
    if (Number.isFinite(seconds) && seconds > productMediaLimits.videoSeconds + 0.5) {
      throw new Error(`${file.name} is ${Math.round(seconds)} seconds long. Videos can be up to ${productMediaLimits.videoSeconds} seconds.`);
    }
  }
  return sendFile(file, file.name);
}

async function sendFile(file: Blob, name: string): Promise<string> {
  const response = await fetch("/api/product-media", { method: "POST", body: file });
  if (!response.ok) throw new Error(`${name}: ${await readApiError(response, "The file could not be uploaded.")}`);
  const { url } = await response.json() as { url: string };
  return url;
}

/** The GIF made from a product's photos. */
export const uploadGif = (gif: Blob) => sendFile(gif, "The product's GIF");

/** The video's length; NaN when this browser can't tell (the server decides if it is usable). */
function videoSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    const address = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (seconds: number) => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(address);
      resolve(seconds);
    };
    const timer = window.setTimeout(() => done(NaN), 10_000);
    video.preload = "metadata";
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(NaN);
    video.src = address;
  });
}

export async function compressImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error(`${file.name} is not an image.`);
  }
  if (file.size > maxSourceImageBytes) {
    throw new Error(`${file.name} is larger than 15 MB.`);
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser doesn't support local image uploads.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser couldn't prepare the selected image.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let image = canvas.toDataURL("image/jpeg", 0.78);
    if (image.length > maxUploadedImageCharacters) {
      image = canvas.toDataURL("image/jpeg", 0.58);
    }
    if (image.length > maxUploadedImageCharacters) {
      throw new Error(`${file.name} is too detailed to store in this browser. Choose a smaller image.`);
    }
    return image;
  } finally {
    bitmap.close();
  }
}
