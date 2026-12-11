"use client";

import { useEffect, useRef } from "react";
import { isVideoSource } from "../lib/productMedia";

type Props = {
  src: string;
  alt: string;
  loading?: "lazy" | "eager";
  /**
   * How a video behaves. "still": its first frame, for small pictures. "loop": plays
   * silently while on screen. "controls": plays with sound and a play bar.
   */
  video?: "still" | "loop" | "controls";
};

/** A product's picture: a photo, a GIF or a short video. */
export default function ProductMedia({ src, alt, loading, video = "still" }: Props) {
  const element = useRef<HTMLVideoElement>(null);
  const isVideo = isVideoSource(src);

  useEffect(() => {
    const player = element.current;
    if (!player || video !== "loop") return;
    // People who turned animations off, or are saving data, see the first frame.
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) player.play().catch(() => undefined); // e.g. low-power mode
      else player.pause();
    }, { threshold: 0.25 });
    observer.observe(player);
    return () => observer.disconnect();
  }, [src, video, isVideo]);

  if (!isVideo) return <img src={src} alt={alt} loading={loading} />;
  // #t makes iPhones show a frame before the video plays.
  return video === "controls"
    ? <video src={src} aria-label={alt} controls autoPlay loop playsInline />
    : <video ref={element} src={`${src}#t=0.1`} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} muted loop playsInline preload="metadata" tabIndex={-1} />;
}
