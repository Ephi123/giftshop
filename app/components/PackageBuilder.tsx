"use client";

import { useEffect, useMemo, useState } from "react";
import ProductMedia from "./ProductMedia";
import { RegularPrice } from "./SalePrice";
import { usePreferences } from "./Preferences";
import { usePricing } from "../lib/usePricing";
import { itemsTotal, packageLimits, type PackageCartEntry } from "../lib/packages";
import { getProductStock, type Product } from "../lib/shop";
import { formatQuantity, quantityStep, roundQuantity, soldByAmount, unitField, priceUnitLabel } from "../lib/units";

// "Make your own package": the customer mixes products (e.g. tef, shiro, berbere, or
// roses and a candle), names it ("For Mom"), and it goes in the bag as one package.

type Props = {
  products: Product[];
  onAdd: (entry: PackageCartEntry) => void;
  onClose: () => void;
};

export default function PackageBuilder({ products, onAdd, onClose }: Props) {
  const { t } = usePreferences();
  const { price } = usePricing();
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<{ productId: string; quantity: number }[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [onClose]);

  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const found = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return products
      .filter((product) => getProductStock(product) > 0 && !chosen.some((item) => item.productId === product.id))
      .filter((product) => {
        const text = `${product.name} ${t(product.name)} ${product.category} ${t(product.category)}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .slice(0, 24);
  }, [products, search, chosen, t]);

  const lines = chosen.flatMap((item) => {
    const product = byId.get(item.productId);
    return product ? [{ product, quantity: item.quantity }] : [];
  });
  const total = itemsTotal(lines.map(({ product, quantity }) => ({ price: product.price, quantity })));

  function add(product: Product) {
    if (chosen.length >= packageLimits.items) return setError(t("A package can have at most {count} products.", { count: packageLimits.items }));
    setError("");
    // Start at 1 piece, or 1 kg (every kg step divides 1 kg) when there's that much.
    const first = getProductStock(product) >= 1 ? 1 : quantityStep(product);
    setChosen((current) => [...current, { productId: product.id, quantity: first }]);
  }

  function change(productId: string, direction: 1 | -1) {
    const product = byId.get(productId);
    if (!product) return;
    const step = quantityStep(product);
    setChosen((current) => current.flatMap((item) => {
      if (item.productId !== productId) return [item];
      const next = roundQuantity(item.quantity + direction * step);
      if (next < step - 1e-9) return [];
      if (next > getProductStock(product) + 1e-9) {
        setError(t("Only {count} {name} left in stock.", { count: formatQuantity(getProductStock(product), product.saleUnit), name: t(product.name) }));
        return [item];
      }
      return [{ ...item, quantity: next }];
    }));
  }

  function submit() {
    const packageName = name.replace(/\s+/g, " ").trim();
    if (!packageName) return setError(t("Give your package a name, like “For Mom”."));
    if (!lines.length) return setError(t("Add at least one product to your package."));
    onAdd({
      key: `custom:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      kind: "custom",
      name: packageName,
      image: lines[0].product.image,
      price: total,
      items: lines.map(({ product, quantity }) => ({ productId: product.id, name: product.name, quantity, ...unitField(product.saleUnit) })),
      quantity: 1,
    });
  }

  return (
    <div className="song-chooser-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="song-chooser modal-card package-builder" role="dialog" aria-modal="true" aria-labelledby="package-builder-title">
        <button type="button" className="close-button modal-close" onClick={onClose} aria-label={t("Close")}>×</button>
        <div className="song-chooser-head">
          <p className="eyebrow"><span aria-hidden="true">🧺</span> {t("Your own mix")}</p>
          <h2 id="package-builder-title">{t("Make your own package")}</h2>
        </div>

        <label className="field-label">{t("Package name")}
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={packageLimits.customName} placeholder={t("For Mom, Asbeza for the month…")} autoFocus />
        </label>

        <div className="package-builder-chosen">
          {lines.length === 0 ? (
            <p className="word-card-empty">{t("Nothing in it yet. Add products below.")}</p>
          ) : lines.map(({ product, quantity }) => (
            <div className="package-item-row" key={product.id}>
              <ProductMedia src={product.image} alt="" />
              <span className="package-item-name"><b>{t(product.name)}</b><small>{price(product.price)}{priceUnitLabel(product) ? ` ${t(priceUnitLabel(product))}` : ""} <RegularPrice item={product} price={price} /></small></span>
              <div className="quantity-control">
                <button type="button" onClick={() => change(product.id, -1)} aria-label={t("Less {name}", { name: t(product.name) })}>−</button>
                <span>{formatQuantity(quantity, product.saleUnit)}</span>
                <button type="button" onClick={() => change(product.id, 1)} aria-label={t("More {name}", { name: t(product.name) })}>+</button>
              </div>
            </div>
          ))}
        </div>

        <label className="shop-search package-builder-search">
          <span className="visually-hidden">{t("Search products")}</span>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search: tef, shiro, roses…")} maxLength={60} />
        </label>
        <ul className="package-builder-results">
          {found.map((product) => (
            <li key={product.id}>
              <ProductMedia src={product.image} alt="" loading="lazy" />
              <span><b>{t(product.name)}</b><small>{price(product.price)}{priceUnitLabel(product) ? ` ${t(priceUnitLabel(product))}` : ""} <RegularPrice item={product} price={price} /></small></span>
              <button type="button" className="text-button" onClick={() => add(product)}>+ {t("Add")}</button>
            </li>
          ))}
          {found.length === 0 && <li className="word-card-empty">{t("No products match.")}</li>}
        </ul>

        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="package-builder-foot">
          <span>{t("Total")} <b>{price(total)}</b></span>
          <button type="button" className="button button-dark" onClick={submit} disabled={!lines.length}>{t("Add package to bag")} <span>↗</span></button>
        </div>
      </section>
    </div>
  );
}
