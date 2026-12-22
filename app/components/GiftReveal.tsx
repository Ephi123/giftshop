"use client";

import { useEffect, useId, useRef, useState } from "react";
import { celebrate, prefersReducedMotion } from "./celebrate";
import ProductMedia from "./ProductMedia";
import { useT } from "./Preferences";
import { formatQuantity, type SaleUnit, soldByAmount } from "../lib/units";

export type RevealItem = { name: string; image: string; quantity: number; unit?: SaleUnit; options?: Record<string, string> };

/**
 * The opening moment: a woven mesob (መሶብ) sways in, its pointed lid lifts away
 * with a burst of light and confetti, and the photo of the gift rises out of the
 * basket with the sender's face and name. Tap to skip.
 */
export function MesobReveal({
  senderName,
  senderImage,
  item,
  onDone,
}: {
  senderName?: string;
  senderImage?: string | null;
  item?: RevealItem;
  onDone: () => void;
}) {
  const t = useT();
  const [phase, setPhase] = useState<"enter" | "open" | "rise" | "leave">("enter");
  const doneRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/:/g, "");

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
        const box = stageRef.current?.getBoundingClientRect();
        celebrate({ x: box ? box.left + box.width / 2 : undefined, y: box ? box.top + box.height * 0.35 : undefined });
      }, 1600),
      window.setTimeout(() => setPhase("rise"), 1950),
      window.setTimeout(() => setPhase("leave"), 4600),
      window.setTimeout(finish, 5200),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The woven bands of a mesob: straw, then red, gold, green and purple rings.
  const bands = ["#b3261e", "#f2b632", "#1f7a4d", "#6d2f8f", "#f2b632", "#b3261e"];

  return (
    <div className={`mesob-reveal phase-${phase}`} role="dialog" aria-label={t("Opening your gift")} onClick={finish}>
      <div className="mesob-glow" aria-hidden="true" />
      <div className="mesob-rays" aria-hidden="true" />
      <p className="mesob-kicker">
        <span lang="am">{senderName ? `ከ${senderName} በፍቅር` : "በፍቅር የተላከ"}</span>
        <span>{senderName ? t("FROM {name}, WITH LOVE", { name: senderName.toUpperCase() }) : t("SOMETHING SPECIAL, JUST FOR YOU")}</span>
      </p>
      <div className="mesob-stage" ref={stageRef} aria-hidden="true">
        {item?.image && (
          <figure className="mesob-photo">
            <ProductMedia src={item.image} alt="" video="loop" />
          </figure>
        )}
        {/* Basket: foot and bowl. The photo sits behind it, so it seems to rise from inside. */}
        <svg className="mesob-svg mesob-basket" viewBox="0 0 200 240">
          <defs>
            <clipPath id={`bowl-${uid}`}><path d="M24 118 Q100 146 176 118 L156 168 Q100 186 44 168 Z" /></clipPath>
            <clipPath id={`foot-${uid}`}><path d="M74 172 Q100 180 126 172 L140 226 Q100 238 60 226 Z" /></clipPath>
            <pattern id={`weave-${uid}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
              <rect width="7" height="7" fill="#d8a45a" />
              <path d="M0 3.5h7" stroke="#b98238" strokeWidth="1.4" />
            </pattern>
            <pattern id={`zigzag-${uid}`} width="16" height="10" patternUnits="userSpaceOnUse">
              <rect width="16" height="10" fill="#f2b632" />
              <path d="M0 10 L4 0 L8 10 L12 0 L16 10" fill="#b3261e" />
            </pattern>
          </defs>
          <ellipse cx="100" cy="230" rx="62" ry="7" fill="rgba(0,0,0,.28)" />
          <g clipPath={`url(#foot-${uid})`}>
            <rect x="50" y="160" width="100" height="80" fill={`url(#weave-${uid})`} />
            {bands.slice(0, 4).map((color, index) => <rect key={color + index} x="50" y={182 + index * 11} width="100" height="4" fill={color} />)}
          </g>
          <g clipPath={`url(#bowl-${uid})`}>
            <rect x="20" y="110" width="160" height="80" fill={`url(#weave-${uid})`} />
            <rect x="20" y="136" width="160" height="10" fill={`url(#zigzag-${uid})`} />
            {bands.map((color, index) => <rect key={`b${index}`} x="20" y={126 + index * 8 + (index > 1 ? 10 : 0)} width="160" height="3" fill={color} />)}
          </g>
          {/* Rim: the front lip of the bowl. */}
          <path d="M24 118 Q100 146 176 118" fill="none" stroke="#7a4a1c" strokeWidth="5" strokeLinecap="round" />
        </svg>
        {/* Lid: the tall pointed cover (ክዳን), lifted off when the gift opens. */}
        <svg className="mesob-svg mesob-lid" viewBox="0 0 200 240">
          <defs>
            <clipPath id={`lid-${uid}`}><path d="M100 16 Q112 60 170 116 Q100 140 30 116 Q88 60 100 16 Z" /></clipPath>
          </defs>
          <g clipPath={`url(#lid-${uid})`}>
            <rect x="20" y="10" width="160" height="140" fill={`url(#weave-${uid})`} />
            <rect x="20" y="92" width="160" height="10" fill={`url(#zigzag-${uid})`} />
            {bands.map((color, index) => <rect key={`l${index}`} x="20" y={40 + index * 12} width="160" height="3.5" fill={color} />)}
          </g>
          <path d="M30 116 Q100 140 170 116" fill="none" stroke="#7a4a1c" strokeWidth="4" strokeLinecap="round" />
          <circle cx="100" cy="16" r="6" fill="#7a4a1c" />
        </svg>
      </div>
      <div className="mesob-from">
        {senderImage
          ? <img className="mesob-from-avatar" src={senderImage} alt="" />
          : <span className="mesob-from-avatar mesob-from-initial" aria-hidden="true">{senderName?.charAt(0).toUpperCase() || "♥"}</span>}
        <span>
          <b>{senderName || t("Someone special")}</b>
          <small>{item ? t("sent you {name}", { name: t(item.name) }) : t("sent you a gift")}</small>
        </span>
      </div>
      <p className="mesob-hint">{t("Tap to skip")}</p>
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
            <ProductMedia src={item.image} alt="" />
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
          <ProductMedia src={current.image} alt={t(current.name)} key={current.image} video="loop" />
          <span className="gift-photo-caption">
            <small>{t("YOUR GIFT")}</small>
            <b>{t(current.name)}{soldByAmount({ saleUnit: current.unit }) ? ` · ${formatQuantity(current.quantity, current.unit)}` : current.quantity > 1 ? ` × ${current.quantity}` : ""}</b>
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
