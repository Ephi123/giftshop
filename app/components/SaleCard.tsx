"use client";

import { useEffect, useState } from "react";
import { describeSale, isPublicSale, wishOf, type PublicSale } from "../lib/holidaySale";
import { saleLook } from "../lib/saleTemplates";
import { usePreferences } from "./Preferences";

/** The holiday sale at the top of a customer's account: running now, or announced. */
export default function SaleCard() {
  const { t, lang } = usePreferences();
  const [sale, setSale] = useState<PublicSale | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/holiday-sale", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: unknown) => { if (active && isPublicSale(value)) setSale(value); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!sale) return null;
  const wish = wishOf(sale, lang);
  const { title, dates } = describeSale(sale, lang, t);
  const look = saleLook(sale);
  return (
    <section className={`sale-card tilet-cloth ${look.className}`} style={look.style} aria-label={t("Holiday sale")}>
      <div className="sale-card-words">
      <span className="sale-card-percent" aria-hidden="true">−{sale.percent}%</span>
      <div>
        {wish && <p className="holiday-wish">{wish}</p>}
        <h2>{title}</h2>
        <p>{dates}</p>
        {!sale.everything && sale.categories.length > 0 && <p>{sale.categories.map((name) => t(name)).join(" · ")}</p>}
      </div>
      {sale.running && <a className="button button-dark" href="/?sale=1#shop">{t("Shop the sale")} <span>↗</span></a>}
      </div>
    </section>
  );
}
