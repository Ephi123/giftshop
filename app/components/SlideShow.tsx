"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { usePreferences } from "./Preferences";

// Slides side by side that move on by themselves (not while someone touches or points at them, and
// not for people who asked for less motion), with arrows and a mark for each slide.

const EVERY_MS = 5000;

export default function SlideShow({ label, slides, heading, look, onSlide }: {
  label: string;
  /** Each an .sale-slide element with its own key. */
  slides: ReactNode[];
  heading?: ReactNode;
  look?: { className: string; style?: CSSProperties };
  /** Told which slide shows. */
  onSlide?: (index: number) => void;
}) {
  const { t } = usePreferences();
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  function goTo(index: number) {
    const element = track.current;
    if (!element) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({ left: ((index + count) % count) * element.clientWidth, behavior: still ? "instant" : "smooth" });
  }

  useEffect(() => {
    if (count < 2 || paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => { if (!document.hidden) goTo(current + 1); }, EVERY_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, paused, count]);

  return (
    <section
      className={`sale-slides tilet-cloth${look ? ` ${look.className}` : ""}`}
      style={look?.style}
      aria-label={label}
      aria-roledescription="carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
    >
      {heading}
      {count > 0 && (
        <div
          className="sale-slides-track"
          ref={track}
          onScroll={(event) => {
            const index = Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth);
            if (index === current) return;
            setCurrent(index);
            onSlide?.(index);
          }}
        >
          {slides}
        </div>
      )}
      {count > 1 && (
        <div className="sale-slides-controls">
          <button type="button" onClick={() => goTo(current - 1)} aria-label={t("Previous slide")}>←</button>
          <div>
            {slides.map((_, index) => (
              <button
                type="button"
                key={index}
                className={index === current ? "active" : ""}
                aria-label={t("Show slide {number}", { number: index + 1 })}
                aria-current={index === current}
                onClick={() => goTo(index)}
              />
            ))}
          </div>
          <button type="button" onClick={() => goTo(current + 1)} aria-label={t("Next slide")}>→</button>
        </div>
      )}
    </section>
  );
}
