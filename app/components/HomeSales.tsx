"use client";

import { useEffect, useState } from "react";
import { saleDay } from "../lib/holidaySale";
import type { HomeSale } from "../lib/ownSale";
import { saleLook } from "../lib/saleTemplates";
import { sellerLink } from "../lib/sellers";
import { usePreferences } from "./Preferences";
import ProductMedia from "./ProductMedia";
import SlideShow from "./SlideShow";

/** At the top of the home page: the shops' and services' own sales Mesob chose, each in its template. */
export default function HomeSales() {
  const { t, lang, calendar } = usePreferences();
  const [sales, setSales] = useState<HomeSale[]>([]);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    let active = true;
    fetch("/api/home-sales", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active && Array.isArray(value)) setSales(value as HomeSale[]); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const shown = sales[current] ?? sales[0];
  if (!shown) return null;
  // Over the page's own sale look, so a template never mixes with another one's colours.
  const lookOf = (sale: HomeSale) => {
    const look = saleLook(sale);
    return { ...look, className: `sale-look-own ${look.className}` };
  };
  return (
    <SlideShow
      label={t("Sales from our shops and services")}
      look={lookOf(shown)}
      onSlide={setCurrent}
      slides={sales.map((sale) => {
        const look = lookOf(sale);
        return (
          <a className={`sale-slide home-sale-slide ${look.className}`} style={look.style} href={sellerLink(sale.sellerId)} key={`${sale.kind}-${sale.sellerId}`}>
            <div className={`sale-slide-pictures pictures-${sale.pictures.length || 1}`}>
              {sale.pictures.length
                ? sale.pictures.map((picture, index) => <span key={index}><ProductMedia src={picture.image} alt={t(picture.name)} loading="lazy" video="loop" /></span>)
                : <span className="home-sale-no-picture" aria-hidden="true">{sale.kind === "shop" ? "🛍" : "🎀"}</span>}
            </div>
            <div className="sale-slide-words">
              <span className="sale-badge">{t("{percent}% off", { percent: sale.percent })}</span>
              <h2>{sale.sellerName}</h2>
              <p><b>{lang === "am" && sale.nameAm ? sale.nameAm : t(sale.name)}</b> · {t("until {date}", { date: saleDay(sale.endsOn, lang, calendar) })}</p>
              <p>{sale.kind === "shop"
                ? sale.count === 1 ? t("1 product on sale") : t("{count} products on sale", { count: sale.count })
                : sale.count === 1 ? t("1 service on sale") : t("{count} services on sale", { count: sale.count })}</p>
              <span className="button button-dark">{t("See the sale")} <span>↗</span></span>
            </div>
          </a>
        );
      })}
    />
  );
}
