"use client";

import { useEffect, useState } from "react";
import ProductMedia from "./ProductMedia";
import { usePreferences } from "./Preferences";
import PackageBuilder from "./PackageBuilder";
import { usePricing } from "../lib/usePricing";
import { itemsTotal, scaleToBudget, type PackageCartEntry, type PackageContent, type ShopPackage } from "../lib/packages";
import { formatQuantity } from "../lib/units";
import type { Product } from "../lib/shop";

// The shop's packages: the admin's ready-made mixes (Asbeza, Valentine…) and
// "Make your own package". Asbeza-style packages can be fitted to a budget.

type Props = {
  /** Products on sale, for "Make your own package". */
  products: Product[];
  onAdd: (entry: PackageCartEntry) => void;
};

const contentsOf = (pkg: ShopPackage, quantities?: number[]): PackageContent[] =>
  pkg.items.map((item, index) => ({ productId: item.productId, name: item.name, quantity: quantities ? quantities[index] : item.quantity, ...(item.unit === "kg" ? { unit: "kg" as const } : {}) }));

export default function PackagesSection({ products, onAdd }: Props) {
  const { t } = usePreferences();
  const { price, pricing } = usePricing();
  const [packages, setPackages] = useState<ShopPackage[]>([]);
  const [budgets, setBudgets] = useState<Record<string, string>>({});
  const [building, setBuilding] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/packages", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active && Array.isArray(value)) setPackages(value as ShopPackage[]); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  // Budgets are typed in the buyer's currency; packages are priced in birr.
  const toEtb = (amount: number) => (pricing.currency === "USD" && pricing.etbPerUsd ? amount * pricing.etbPerUsd : amount);
  const currencyWord = pricing.currency === "USD" ? t("US dollars") : t("birr");

  if (!packages.length && !products.length) return null;

  return (
    <section className="packages-section" id="packages" aria-labelledby="packages-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{t("Mixed and ready")}</p>
          <h2 id="packages-title">{t("Packages")} <em lang="am">ጥቅሎች</em></h2>
        </div>
        <div className="section-aside packages-aside">
          <p>{t("Ready-made mixes for the kitchen, the holidays and the people you love. Or make your own and give it a name.")}</p>
          <button type="button" className="button button-dark" onClick={() => setBuilding(true)}>🧺 {t("Make your own package")}</button>
        </div>
      </div>

      {packages.length > 0 && (
        <div className="package-grid">
          {packages.map((pkg) => {
            const available = pkg.items.every((item) => item.available);
            const separate = itemsTotal(pkg.items);
            const typed = Number(budgets[pkg.id]);
            // Rounded to the cent, exactly as the order sends it, so the shop and server agree.
            const budgetEtb = typed > 0 ? Math.round(toEtb(typed) * 100) / 100 : 0;
            const scaled = pkg.allowBudget && budgetEtb > 0 ? scaleToBudget(pkg.items, pkg.price, budgetEtb) : null;
            const fitted = scaled && scaled.ok ? scaled : null;
            const shown = fitted ? contentsOf(pkg, fitted.quantities) : contentsOf(pkg);
            const shownPrice = fitted ? fitted.price : pkg.price;
            // Stock for a budget package is checked again when the order is placed.
            const add = () => onAdd({
              key: `package:${pkg.id}:${fitted ? budgetEtb : ""}`,
              kind: "package", packageId: pkg.id, ...(fitted ? { budget: budgetEtb } : {}),
              name: pkg.name, image: pkg.image, price: shownPrice, items: shown, quantity: 1,
            });
            return (
              <article className="package-card" key={pkg.id}>
                <div className="package-card-image">
                  {pkg.image ? <ProductMedia src={pkg.image} alt="" loading="lazy" video="loop" /> : <span aria-hidden="true">🧺</span>}
                  {pkg.tag && <span className="product-tag">{t(pkg.tag)}</span>}
                </div>
                <div className="package-card-body">
                  <h3>{t(pkg.name)}</h3>
                  {pkg.description && <p className="package-card-description">{t(pkg.description)}</p>}
                  <ul className="package-contents">
                    {shown.map((item) => <li key={item.productId}><b>{formatQuantity(item.quantity, item.unit)}</b> {t(item.name)}</li>)}
                  </ul>
                  <div className="package-price-row">
                    <span className="package-price">{price(shownPrice)}</span>
                    {!fitted && separate > pkg.price && <s className="package-separate">{price(separate)}</s>}
                    {!fitted && separate > pkg.price && <span className="package-saving">{t("Save {amount}", { amount: price(separate - pkg.price) })}</span>}
                  </div>
                  {pkg.allowBudget && available && (
                    <label className="package-budget">
                      <span>{t("Your budget ({currency})", { currency: currencyWord })}</span>
                      <input
                        type="number" inputMode="decimal" min="1" step="any"
                        value={budgets[pkg.id] || ""}
                        onChange={(event) => setBudgets((current) => ({ ...current, [pkg.id]: event.target.value }))}
                        placeholder={t("e.g. {amount}", { amount: pricing.currency === "USD" ? "50" : "3000" })}
                      />
                      <small>
                        {scaled && !scaled.ok
                          ? t("The smallest {name} is {amount}.", { name: t(pkg.name), amount: price(scaled.minimum) })
                          : fitted
                            ? t("Fitted to your budget: the amounts above.")
                            : t("Type an amount and we'll fit the package to it.")}
                      </small>
                    </label>
                  )}
                  <button type="button" className="button button-dark package-add" disabled={!available || Boolean(scaled && !scaled.ok)} onClick={add}>
                    {available ? t("Add to bag") : t("Not available right now")} {available && <span>↗</span>}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {building && <PackageBuilder products={products} onAdd={(entry) => { onAdd(entry); setBuilding(false); }} onClose={() => setBuilding(false)} />}
    </section>
  );
}
