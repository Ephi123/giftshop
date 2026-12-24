"use client";

/** A photo for a review, made smaller in the browser: a JPEG data URL of at most 1200 px. */
export async function reviewPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose a photo.");
  if (file.size > 15 * 1024 * 1024) throw new Error("A photo is too large. Choose a smaller one.");
  if (typeof createImageBitmap !== "function") throw new Error("This browser can't add photos.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser can't add photos.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let image = canvas.toDataURL("image/jpeg", 0.8);
    if (image.length > 1_400_000) image = canvas.toDataURL("image/jpeg", 0.6);
    if (image.length > 1_400_000) throw new Error("A photo is too large. Choose a smaller one.");
    return image;
  } finally {
    bitmap.close();
  }
}
