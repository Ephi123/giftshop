"use client";

import { useEffect, useState } from "react";
import PackageCard from "./PackageCard";
import { usePreferences } from "./Preferences";
import PackageBuilder from "./PackageBuilder";
import { type PackageCartEntry, type ShopPackage } from "../lib/packages";
import type { Product } from "../lib/shop";

// The shop's packages: the ready-made mixes of Mesob and the shops (Asbeza, Valentine…) and
// "Make your own package".

type Props = {
  /** Products on sale, for "Make your own package". */
  products: Product[];
  onAdd: (entry: PackageCartEntry) => void;
};

export default function PackagesSection({ products, onAdd }: Props) {
  const { t, lang } = usePreferences();
  const [packages, setPackages] = useState<ShopPackage[]>([]);
  const [building, setBuilding] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/packages", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active && Array.isArray(value)) setPackages(value as ShopPackage[]); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!packages.length && !products.length) return null;

  return (
    <section className="packages-section" id="packages" aria-labelledby="packages-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{t("Mixed and ready")}</p>
          <h2 id="packages-title">{t("Packages")}{lang === "en" && <> <em lang="am">ጥቅሎች</em></>}</h2>
        </div>
        <div className="section-aside packages-aside">
          <p>{t("Ready-made mixes for the kitchen, the holidays and the people you love. Or make your own and give it a name.")}</p>
          <button type="button" className="button button-dark" onClick={() => setBuilding(true)}>🧺 {t("Make your own package")}</button>
        </div>
      </div>

      {packages.length > 0 ? (
        <div className="package-grid">
          {packages.map((pkg) => <PackageCard key={pkg.id} pkg={pkg} onAdd={onAdd} />)}
        </div>
      ) : (
        // No ready-made packages yet: an invitation to mix one, with a peek at what can go in it.
        <button type="button" className="package-invite" onClick={() => setBuilding(true)}>
          <span className="package-invite-pictures" aria-hidden="true">
            {products.filter((product, index, all) => product.image && all.findIndex((other) => other.image === product.image) === index).slice(0, 4).map((product) => <img key={product.id} src={product.image} alt="" loading="lazy" />)}
          </span>
          <span className="package-invite-text">
            <b>{t("Mix your own little basket")}</b>
            <small>{t("Pick a few things they love, give it a name like “For Mom”, and we pack it together with your message.")}</small>
            <em>🧺 {t("Start mixing")} →</em>
          </span>
        </button>
      )}

      {building && <PackageBuilder products={products} onAdd={(entry) => { onAdd(entry); setBuilding(false); }} onClose={() => setBuilding(false)} />}
    </section>
  );
}
