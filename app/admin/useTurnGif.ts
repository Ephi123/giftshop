"use client";

import { useEffect, useRef, useState } from "react";
import { encodeGif } from "../lib/gifEncoder";
import { isGifSource, isVideoSource } from "../lib/productMedia";
import { uploadGif } from "./uploadPicture";

// Joins a product's photos (main, then the other sides) into one GIF that customers can
// choose on the product page. It is rebuilt when the photos change, and uploaded only
// when the product is saved.

const SIZE = 560;
const FRAME_MS = 900;

/** One photo as a square frame, cropped the way the product page shows it. */
async function readFrame(source: string): Promise<Uint8ClampedArray | null> {
  try {
    // Not from the cache: a copy loaded for an <img> may not allow reading its pixels.
    const response = await fetch(source, source.startsWith("data:") ? undefined : { cache: "no-store" });
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const scale = Math.max(SIZE / bitmap.width, SIZE / bitmap.height);
    const width = bitmap.width * scale, height = bitmap.height * scale;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, SIZE, SIZE);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, (SIZE - width) / 2, (SIZE - height) / 2, width, height);
    bitmap.close();
    return context.getImageData(0, 0, SIZE, SIZE).data;
  } catch {
    return null; // a website that doesn't let its pictures be read
  }
}

async function buildGif(photos: string[]): Promise<Blob | null> {
  const frames = (await Promise.all(photos.map(readFrame))).filter((frame) => frame !== null);
  if (frames.length < 2) return null;
  return new Blob([encodeGif(frames, SIZE, SIZE, FRAME_MS)], { type: "image/gif" });
}

const photosOf = (pictures: string[]) =>
  Array.from(new Set(pictures)).filter((source) => source && !isVideoSource(source) && !isGifSource(source));

type Saved = { pictures: string[]; animation?: string } | null;

export function useTurnGif(pictures: string[], saved: Saved) {
  const photos = photosOf(pictures);
  const key = photos.join("\n");
  // The product's own GIF still fits when its photos haven't changed.
  const keep = saved?.animation && photosOf(saved.pictures).join("\n") === key ? saved.animation : "";
  const job = useRef<{ key: string; gif: Promise<Blob | null> } | null>(null);
  const [built, setBuilt] = useState<{ key: string; preview: string } | null>(null);

  function start(): Promise<Blob | null> {
    if (job.current?.key !== key) job.current = { key, gif: buildGif(photos) };
    return job.current.gif;
  }

  useEffect(() => {
    if (photos.length < 2 || keep) return;
    let active = true;
    let address = "";
    void start().catch(() => null).then((gif) => {
      if (!active) return;
      address = gif ? URL.createObjectURL(gif) : "";
      setBuilt({ key, preview: address });
    });
    return () => {
      active = false;
      if (address) URL.revokeObjectURL(address);
    };
    // The key stands for the photos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, keep]);

  const ready = built?.key === key;
  return {
    enoughPhotos: photos.length >= 2,
    /** The GIF to show in the form; empty while it is being made or if it can't be. */
    preview: keep || (ready ? built.preview : ""),
    failed: !keep && ready && !built.preview,
    /** The address to save with the product, uploading the GIF if it is new. */
    async save(): Promise<string | undefined> {
      if (photos.length < 2) return undefined;
      if (keep) return keep;
      const gif = await start().catch(() => null);
      return gif ? uploadGif(gif) : undefined;
    },
  };
}
