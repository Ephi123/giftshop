"use client";

import { useEffect, useState } from "react";
import ProductMedia from "./ProductMedia";
import { RegularPrice } from "./SalePrice";
import { usePreferences } from "./Preferences";
import type { Product } from "../lib/shop";

// The home page picture: the shop's best sellers right now, one after another.
// Each slide links to its product. Until they load (or if there are none) the
// original wrapped-gift photo shows. Slides change every 5 s, pause while hovered
// or focused, and stay still for visitors who prefer reduced motion.

type BestSeller = Product & { bestSeller: boolean };

const FALLBACK = "https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=1500&q=90";
const EVERY_MS = 5_000;

export default function HeroBestSellers({ price, fallback }: { price: (amount: number) => string; fallback?: { src: string; alt: string } }) {
  const { t } = usePreferences();
  const [items, setItems] = useState<BestSeller[]>([]);
  const [period, setPeriod] = useState("new");
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/products/bestsellers")
      .then((response) => (response.ok ? response.json() : null))
      .then((result: { period?: string; products?: BestSeller[] } | null) => {
        if (cancelled || !result?.products?.length) return;
        setItems(result.products.filter((product) => product.image));
        setPeriod(result.period || "new");
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setStill(query.matches);
    const change = () => setStill(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    if (items.length < 2 || paused || still) return;
    const timer = window.setInterval(() => setCurrent((index) => (index + 1) % items.length), EVERY_MS);
    return () => window.clearInterval(timer);
  }, [items.length, paused, still]);

  if (!items.length) {
    return <img className="hero-slide-fallback" src={fallback?.src || FALLBACK} alt={fallback?.alt || t("A carefully wrapped gift with flowers")} />;
  }

  const label = period === "30" ? t("Best seller this month") : period === "90" ? t("Best seller this season") : period === "all" ? t("Best seller") : t("New in");
  return (
    <div
      className="hero-slides"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label={t("Our best sellers")}
    >
      {items.map((product, index) => (
        <a
          key={product.id}
          href={`/product/${product.id}`}
          className={`hero-slide${index === current ? " active" : ""}`}
          style={{ backgroundColor: product.color }}
          aria-hidden={index !== current}
          tabIndex={index === current ? 0 : -1}
          aria-label={t("{name}, {price}", { name: t(product.name), price: price(product.price) })}
        >
          <ProductMedia src={product.image} alt={t(product.name)} loading={index === 0 ? "eager" : "lazy"} video="loop" />
          <span className="hero-slide-caption">
            <small>{product.bestSeller ? <>★ {label}</> : <>✦ {t("New in")}</>}</small>
            <b>{t(product.name)}</b>
            <span>{price(product.price)} <RegularPrice item={product} price={price} /> →</span>
          </span>
        </a>
      ))}
      {items.length > 1 && (
        <div className="hero-slide-dots" role="group" aria-label={t("Choose a best seller")}>
          {items.map((product, index) => (
            <button
              type="button"
              key={product.id}
              className={index === current ? "active" : ""}
              aria-label={t("Show {name}", { name: t(product.name) })}
              aria-pressed={index === current}
              onClick={() => setCurrent(index)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
