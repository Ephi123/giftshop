"use client";

import { useEffect, useRef, useState } from "react";
import { describeSale, wishOf, type PublicSale } from "../lib/holidaySale";
import { sortProductsByNewest, type Product } from "../lib/shop";
import { soldByKg } from "../lib/units";
import ProductMedia from "./ProductMedia";
import { usePreferences } from "./Preferences";
import { RegularPrice } from "./SalePrice";

// The holiday sale at the top of the shop. One category on sale: a slide for each
// product. Several: a slide for each category, with pictures of some of its products.
// Only packages on sale: just the wish and the words.

const EVERY_MS = 5000;
const MAX_PRODUCT_SLIDES = 8;
const PICTURES_PER_CATEGORY = 4;

type Props = {
  sale: PublicSale;
  /** The products on sale. */
  products: Product[];
  price: (amountEtb: number) => string;
  /** Shows a category, or everything on sale, in the shop below. */
  onShow: (category: string | null) => void;
};

export default function SaleSlides({ sale, products, price, onShow }: Props) {
  const { t, lang } = usePreferences();
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);

  const newest = sortProductsByNewest(products);
  const categories = Array.from(new Set(newest.map((product) => product.category)))
    .map((name) => ({ name, products: newest.filter((product) => product.category === name) }));
  const byCategory = categories.length > 1;
  const productSlides = newest.slice(0, MAX_PRODUCT_SLIDES);
  const slideCount = byCategory ? categories.length : productSlides.length;

  function goTo(index: number) {
    const element = track.current;
    if (!element) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({ left: ((index + slideCount) % slideCount) * element.clientWidth, behavior: still ? "instant" : "smooth" });
  }

  useEffect(() => {
    if (slideCount < 2 || paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => { if (!document.hidden) goTo(current + 1); }, EVERY_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, paused, slideCount]);

  const wish = wishOf(sale, lang);
  const { title, dates } = describeSale(sale, lang, t);
  const badge = <span className="sale-badge">{t("{percent}% off", { percent: sale.percent })}</span>;
  const perKg = (product: Product) => (soldByKg(product) ? ` ${t("per kg")}` : "");

  return (
    <section
      className="sale-slides tilet-cloth"
      aria-label={t("Holiday sale")}
      aria-roledescription="carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
    >
      <div className="sale-slides-heading">
        {wish && <p className="holiday-wish">{wish}</p>}
        <p><b>{title}</b> {dates}</p>
        <a href={slideCount ? "#shop" : "#packages"} onClick={() => onShow(null)}>{t("Shop the sale")} →</a>
      </div>
      {slideCount > 0 && <div
        className="sale-slides-track"
        ref={track}
        onScroll={(event) => setCurrent(Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth))}
      >
        {byCategory ? categories.map((category, index) => {
          const pictures = category.products.slice(0, PICTURES_PER_CATEGORY);
          const lowest = category.products.reduce((best, product) => (product.price < best.price ? product : best));
          return (
            <a className="sale-slide" href="#shop" key={category.name} onClick={() => onShow(category.name)}>
              <div className={`sale-slide-pictures pictures-${pictures.length}`}>
                {pictures.map((product) => (
                  <span key={product.id} style={{ backgroundColor: product.color }}>
                    <ProductMedia src={product.image} alt={t(product.name)} loading={index === 0 ? "eager" : "lazy"} video="loop" />
                  </span>
                ))}
              </div>
              <div className="sale-slide-words">
                {badge}
                <h2>{t(category.name)}</h2>
                <p>{category.products.length === 1 ? t("1 product on sale") : t("{count} products on sale", { count: category.products.length })}</p>
                <p className="sale-slide-price">{t("From {price}", { price: price(lowest.price) })}{perKg(lowest)} <RegularPrice item={lowest} price={price} /></p>
                <span className="button button-dark">{t("See {name}", { name: t(category.name) })} <span>↗</span></span>
              </div>
            </a>
          );
        }) : productSlides.map((product, index) => (
          <a className="sale-slide" href={`/product/${product.id}`} key={product.id}>
            <div className="sale-slide-pictures pictures-1">
              <span style={{ backgroundColor: product.color }}>
                <ProductMedia src={product.image} alt={t(product.name)} loading={index === 0 ? "eager" : "lazy"} video="loop" />
              </span>
            </div>
            <div className="sale-slide-words">
              {badge}
              <h2>{t(product.name)}</h2>
              <p>{t(product.category)}</p>
              <p className="sale-slide-price">{price(product.price)}{perKg(product)} <RegularPrice item={product} price={price} /></p>
              <span className="button button-dark">{t("See this gift")} <span>↗</span></span>
            </div>
          </a>
        ))}
      </div>}
      {slideCount > 1 && (
        <div className="sale-slides-controls">
          <button type="button" onClick={() => goTo(current - 1)} aria-label={t("Previous slide")}>←</button>
          <div>
            {Array.from({ length: slideCount }, (_, index) => (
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
