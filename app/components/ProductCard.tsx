"use client";

import { useState } from "react";
import { defaultProductOptions, lowestPrice, productImageForOptions, type Product } from "../lib/shop";
import { sellerLink } from "../lib/sellers";
import { soldByAmount, priceUnitLabel } from "../lib/units";
import { usePricing } from "../lib/usePricing";
import { usePreferences } from "./Preferences";
import ProductMedia from "./ProductMedia";
import { RegularPrice, SaleBadge } from "./SalePrice";
import ShareButton from "./ShareButton";
import WishlistButton from "./WishlistButton";

/** A product on the shop and on its seller's page: its colours, its price, and + to add it to the bag. */
export default function ProductCard({ product, index, showSeller = true, near = false, onAdd }: {
  product: Product;
  /** Its place in the list, shown on the picture. */
  index: number;
  /** Who sells it, with a link to their page; not needed on that page itself. */
  showSeller?: boolean;
  /** From a shop in the customer's city. */
  near?: boolean;
  onAdd: (product: Product, options: Record<string, string>) => void;
}) {
  const { t } = usePreferences();
  const { price } = usePricing();
  // The colour chosen on the card: its picture shows, and + adds that colour.
  const [color, setColor] = useState("");
  const options = { ...defaultProductOptions(product), ...(color ? { Color: color } : {}) };
  const link = `/product/${product.id}${color ? `?color=${encodeURIComponent(color)}` : ""}`;

  return (
    <article className="product-card">
      <div className="product-image" style={{ backgroundColor: product.color }}>
        <a className="product-image-link" href={link} aria-label={t("View {name}", { name: t(product.name) })}>
          <ProductMedia src={color ? productImageForOptions(product, options) : product.image} alt={t(product.name)} loading="lazy" video="loop" />
        </a>
        {product.tag && <span className="product-tag">{t(product.tag)}</span>}
        <SaleBadge item={product} />
        <button type="button" className="quick-add" onClick={() => onAdd(product, options)} aria-label={t("Add {name} to bag", { name: t(product.name) })}>+</button>
        <ShareButton compact kind="product" id={product.id} name={t(product.name)} price={`${price(product.price)}${priceUnitLabel(product) ? ` ${t(priceUnitLabel(product))}` : ""}`} color={color || undefined} />
        <WishlistButton productId={product.id} name={t(product.name)} />
        <span className="image-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div className="product-details">
        <div><a className="product-title-link" href={link}><h3>{t(product.name)}</h3></a><span className="product-price">{product.sizePrices && lowestPrice(product) < product.price ? t("From {price}", { price: price(lowestPrice(product)) }) : price(product.price)}{priceUnitLabel(product) && <small className="price-unit"> {t(priceUnitLabel(product))}</small>} <RegularPrice item={product} price={price} /></span></div>
        {product.rating && product.rating.count > 0 && (
          <a className="card-rating" href={`${link}#reviews`} aria-label={t("{average} out of 5 stars from {count} reviews", { average: product.rating.average, count: product.rating.count })}>
            <span aria-hidden="true">★</span> {product.rating.average.toFixed(1)} <small>({product.rating.count})</small>
          </a>
        )}
        {showSeller && product.seller && product.sellerId && <a className="card-seller" href={sellerLink(product.sellerId)}>{product.seller}{near && <span className="near-tag"> · 📍 {t("Near you")}</span>}</a>}
        {product.colors?.some((option) => option.images?.length) && (
          <div className="card-colors" role="group" aria-label={t("Color")}>
            {product.colors.map((option) => (
              <button type="button" key={option.name} className={color === option.name ? "selected" : ""} aria-pressed={color === option.name}
                aria-label={t(option.name)} title={t(option.name)} onClick={() => setColor(option.name)}>
                <i style={{ backgroundColor: option.hex }} />
              </button>
            ))}
          </div>
        )}
        <p>{t(product.description)}</p>
      </div>
    </article>
  );
}
