"use client";

import { useState } from "react";
import { itemsTotal, packageContents, scaleToBudget, type PackageCartEntry, type ShopPackage } from "../lib/packages";
import { sellerLink } from "../lib/sellers";
import { formatQuantity } from "../lib/units";
import { usePricing } from "../lib/usePricing";
import { usePreferences } from "./Preferences";
import ProductMedia from "./ProductMedia";
import { RegularPrice, SaleBadge } from "./SalePrice";

/** A ready-made package on the shop and on its seller's page. Asbeza-style ones can be fitted to a budget. */
export default function PackageCard({ pkg, showSeller = true, onAdd }: { pkg: ShopPackage; showSeller?: boolean; onAdd: (entry: PackageCartEntry) => void }) {
  const { t } = usePreferences();
  const { price, pricing } = usePricing();
  const [budget, setBudget] = useState("");
  // Budgets are typed in the buyer's currency; packages are priced in birr.
  const toEtb = (amount: number) => (pricing.currency === "USD" && pricing.etbPerUsd ? amount * pricing.etbPerUsd : amount);
  const currencyWord = pricing.currency === "USD" ? t("US dollars") : t("birr");

  const available = pkg.items.every((item) => item.available);
  const separate = itemsTotal(pkg.items);
  const typed = Number(budget);
  // Rounded to the cent, exactly as the order sends it, so the shop and server agree.
  const budgetEtb = typed > 0 ? Math.round(toEtb(typed) * 100) / 100 : 0;
  const scaled = pkg.allowBudget && budgetEtb > 0 ? scaleToBudget(pkg.items, pkg.price, budgetEtb) : null;
  const fitted = scaled && scaled.ok ? scaled : null;
  const shown = fitted ? packageContents(pkg, fitted.quantities) : packageContents(pkg);
  const shownPrice = fitted ? fitted.price : pkg.price;
  // Stock for a budget package is checked again when the order is placed.
  const add = () => onAdd({
    key: `package:${pkg.id}:${fitted ? budgetEtb : ""}`,
    kind: "package", packageId: pkg.id, ...(fitted ? { budget: budgetEtb } : {}), ...(pkg.sellerId ? { sellerId: pkg.sellerId } : {}),
    name: pkg.name, image: pkg.image, price: shownPrice, items: shown, quantity: 1,
  });
  return (
    <article className="package-card">
      <div className="package-card-image">
        {pkg.image ? <ProductMedia src={pkg.image} alt="" loading="lazy" video="loop" /> : <span aria-hidden="true">🧺</span>}
        {pkg.tag && <span className="product-tag">{t(pkg.tag)}</span>}
      </div>
      <div className="package-card-body">
        <h3>{t(pkg.name)}</h3>
        {showSeller && pkg.seller && pkg.sellerId && <a className="card-seller" href={sellerLink(pkg.sellerId)}>{pkg.seller}</a>}
        {pkg.description && <p className="package-card-description">{t(pkg.description)}</p>}
        <ul className="package-contents">
          {shown.map((item) => <li key={item.productId}><b>{formatQuantity(item.quantity, item.unit)}</b> {t(item.name)}</li>)}
        </ul>
        <div className="package-price-row">
          <span className="package-price">{price(shownPrice)}</span>
          {!fitted && <RegularPrice item={pkg} price={price} />}
          <SaleBadge item={pkg} />
          {!fitted && !pkg.regularPrice && separate > pkg.price && <s className="package-separate">{price(separate)}</s>}
          {!fitted && !pkg.regularPrice && separate > pkg.price && <span className="package-saving">{t("Save {amount}", { amount: price(separate - pkg.price) })}</span>}
        </div>
        {pkg.allowBudget && available && (
          <label className="package-budget">
            <span>{t("Your budget ({currency})", { currency: currencyWord })}</span>
            <input
              type="number" inputMode="decimal" min="1" step="any"
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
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
}
