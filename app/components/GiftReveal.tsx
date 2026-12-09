"use client";

import { useEffect, useRef, useState } from "react";
import { celebrate, prefersReducedMotion } from "./celebrate";
import { useT } from "./Preferences";

export type RevealItem = { name: string; image: string; quantity: number; options?: Record<string, string> };

/**
 * The unwrapping moment shown when the recipient opens their message:
 * a wrapped box drops in, wiggles, the bow and lid pop off with a burst of
 * light and confetti, and the photo of the gift rises out. Tap to skip.
 */
export function GiftUnwrap({ senderName, item, onDone }: { senderName?: string; item?: RevealItem; onDone: () => void }) {
  const t = useT();
  const [phase, setPhase] = useState<"drop" | "open" | "rise" | "leave">("drop");
  const doneRef = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);

  function finish() {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }

  useEffect(() => {
    if (prefersReducedMotion()) {
      finish();
      return;
    }
    const timers = [
      window.setTimeout(() => {
        setPhase("open");
        const box = boxRef.current?.getBoundingClientRect();
        celebrate({ x: box ? box.left + box.width / 2 : undefined, y: box ? box.top + box.height * 0.3 : undefined });
      }, 1500),
      window.setTimeout(() => setPhase("rise"), 1800),
      window.setTimeout(() => setPhase("leave"), 3500),
      window.setTimeout(finish, 4100),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`gift-unwrap phase-${phase}`} role="dialog" aria-label={t("Unwrapping your gift")} onClick={finish}>
      <div className="gift-unwrap-glow" aria-hidden="true" />
      <div className="gift-unwrap-rays" aria-hidden="true" />
      <p className="gift-unwrap-kicker">{senderName ? t("FROM {name}, WITH LOVE", { name: senderName.toUpperCase() }) : t("SOMETHING SPECIAL, JUST FOR YOU")}</p>
      <div className="gift-unwrap-stage">
        {item?.image && (
          <figure className="gift-unwrap-photo" aria-hidden="true">
            <img src={item.image} alt="" />
          </figure>
        )}
        <div className="gift-unwrap-box" ref={boxRef} aria-hidden="true">
          <span className="gift-unwrap-lid"><span className="gift-unwrap-bow" /></span>
          <span className="gift-unwrap-body" />
        </div>
      </div>
      <p className="gift-unwrap-hint">{t("Tap to skip")}</p>
    </div>
  );
}

/** The gift's photo, framed like a keepsake print. Several items fan out; tap to flip through. */
export function GiftPhotos({ items }: { items: RevealItem[] }) {
  const t = useT();
  const photos = items.filter((item) => item.image);
  const [index, setIndex] = useState(0);
  if (!photos.length) return null;
  const current = photos[index % photos.length];
  const others = photos.filter((_, position) => position !== index % photos.length).slice(0, 2);
  const options = current.options ? Object.values(current.options).filter(Boolean).join(" · ") : "";

  return (
    <div className="gift-photos">
      <div className="gift-photo-stack">
        {others.map((item, position) => (
          <figure className={`gift-photo-card behind behind-${position + 1}`} key={`${item.name}-${position}`} aria-hidden="true">
            <img src={item.image} alt="" />
          </figure>
        ))}
        <button
          type="button"
          className="gift-photo-card front"
          onClick={(event) => {
            setIndex((value) => value + 1);
            if (photos.length > 1) return;
            const rect = event.currentTarget.getBoundingClientRect();
            celebrate({ heartsOnly: true, count: 18, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
          }}
          aria-label={photos.length > 1 ? t("Your gift: {name}. Show the next item", { name: current.name }) : t("Your gift: {name}", { name: current.name })}
        >
          <img src={current.image} alt={t(current.name)} key={current.image} />
          <span className="gift-photo-caption">
            <small>{t("YOUR GIFT")}</small>
            <b>{t(current.name)}{current.quantity > 1 ? ` × ${current.quantity}` : ""}</b>
            {options && <em>{options}</em>}
          </span>
          <span className="gift-photo-sparkle s1" aria-hidden="true">✦</span>
          <span className="gift-photo-sparkle s2" aria-hidden="true">✦</span>
          <span className="gift-photo-sparkle s3" aria-hidden="true">✧</span>
        </button>
      </div>
      {photos.length > 1 && (
        <div className="gift-photo-dots" aria-hidden="true">
          {photos.map((item, position) => <span key={`${item.name}-${position}`} className={position === index % photos.length ? "active" : ""} />)}
        </div>
      )}
    </div>
  );
}

/** Soft petals and hearts drifting behind the message. */
export function FloatingPetals() {
  const [petals, setPetals] = useState<Array<{ left: number; delay: number; duration: number; size: number; drift: number; heart: boolean }>>([]);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    setPetals(Array.from({ length: 16 }, (_, index) => ({
      left: Math.random() * 100,
      delay: Math.random() * -18,
      duration: 14 + Math.random() * 12,
      size: 8 + Math.random() * 10,
      drift: (Math.random() - 0.5) * 120,
      heart: index % 3 === 0,
    })));
  }, []);
  return (
    <div className="floating-petals" aria-hidden="true">
      {petals.map((petal, index) => (
        <span
          key={index}
          className={petal.heart ? "petal heart" : "petal"}
          style={{
            left: `${petal.left}%`,
            animationDelay: `${petal.delay}s`,
            animationDuration: `${petal.duration}s`,
            width: petal.size,
            height: petal.size,
            ["--drift" as string]: `${petal.drift}px`,
          }}
        />
      ))}
    </div>
  );
}
