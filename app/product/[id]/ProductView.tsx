"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import ProductMedia from "../../components/ProductMedia";
import ProductReviews from "../../components/ProductReviews";
import { RatingMark } from "../../components/ServiceRating";
import { RegularPrice, SaleBadge } from "../../components/SalePrice";
import ShareButton from "../../components/ShareButton";
import SiteHeader from "../../components/SiteHeader";
import { isGifSource, isVideoSource } from "../../lib/productMedia";
import {
  addProductToCart,
  cartStorageKey,
  defaultProductOptions,
  getProductStock,
  readCart,
  sortProductsByNewest,
} from "../../lib/shop";
import { sellerLink } from "../../lib/sellers";
import { usePricing } from "../../lib/usePricing";
import { ProductStockLimitError, priceFor, stockFor } from "../../lib/shop";
import type { Product } from "../../lib/shop";
import { useT } from "../../components/Preferences";
import { formatQuantity, lineTotal, quantityStep, roundQuantity, soldByAmount, presetsFor, priceUnitLabel } from "../../lib/units";

// Bag badge: pieces count one each; a weighed line (e.g. 2.5 kg) counts as one.
function bagItemCount(lines: { quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + (Number.isInteger(line.quantity) ? line.quantity : 1), 0);
}

// Quick weights offered for products sold by the kg.

export default function ProductView() {
  const { price } = usePricing();
  const t = useT();
  const params = useParams<{ id: string }>();
  const [products, setProducts] = useState<Product[]>([]);
  const [bagCount, setBagCount] = useState<number | undefined>(undefined);
  useEffect(() => {
    try {
      setBagCount(bagItemCount(Object.values(readCart())));
    } catch {
      setBagCount(undefined);
    }
  }, []);
  const [product, setProduct] = useState<Product | null>(null);
  const [activeImage, setActiveImage] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/products"),
      fetch(`/api/products/${encodeURIComponent(params.id)}`),
    ])
      .then(async ([catalogResponse, productResponse]) => {
        const [catalog, selected] = await Promise.all([
          catalogResponse.json(),
          productResponse.json(),
        ]);
        if (!catalogResponse.ok || !Array.isArray(catalog)) {
          throw new Error(t("The product catalog couldn't be loaded."));
        }
        if (!productResponse.ok) throw new Error(t("This gift is no longer available."));
        if (!active) return;
        const currentProduct = selected as Product;
        setProducts(catalog as Product[]);
        setProduct(currentProduct);
        // A colour chosen on the shop's card stays chosen here.
        const asked = new URL(window.location.href).searchParams.get("color");
        const color = currentProduct.colors?.find((option) => option.name === asked);
        setSelectedOptions({ ...defaultProductOptions(currentProduct), ...(color ? { Color: color.name } : {}) });
        setActiveImage(0);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : t("This product couldn't be loaded."));
      });
    return () => { active = false; };
  }, [params.id]);

  useEffect(() => {
    if (!zoomOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setZoomOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [zoomOpen]);

  useEffect(() => {
    if (!product) return;
    // Start at 1 piece or 1 kg, never above what's in stock (in whole steps).
    const step = quantityStep(product);
    const most = Math.floor(roundQuantity(getProductStock(product) / step)) * step;
    setQuantity((current) => roundQuantity(Math.max(step, Math.min(current, most || step))));
  }, [product]);

  const images = useMemo(() => {
    if (!product) return [];
    const colorImages = product.colors?.find((color) => color.name === selectedOptions.Color)?.images;
    // The GIF goes round the main photos, so it isn't offered for a colour with its own.
    const productImages = colorImages?.length ? colorImages : [product.image, ...(product.gallery || []), product.animation || ""];
    return Array.from(new Set(productImages)).filter(Boolean);
  }, [product, selectedOptions.Color]);
  const relatedProducts = useMemo(() => {
    if (!product) return [];
    const availableProducts = sortProductsByNewest(
      products.filter((item) => item.id !== product.id && getProductStock(item) > 0),
    );
    const sameCategory = availableProducts.filter((item) => item.category === product.category);
    const otherGifts = availableProducts.filter((item) => item.category !== product.category);
    return [...sameCategory, ...otherGifts].slice(0, 4);
  }, [product, products]);

  function chooseOption(group: string, value: string) {
    if (group === "Color") {
      setActiveImage(0);
      setZoomOpen(false);
    }
    setSelectedOptions((current) => ({ ...current, [group]: value }));
    // Another size may have less in stock: start again from one.
    if (group === "Size") setQuantity(quantityStep(product));
  }

  async function addToBag() {
    if (!product) return;
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}`);
      if (!response.ok) throw new Error(t("This product is no longer available."));
      const currentProduct = await response.json() as Product;
      const next = addProductToCart(readCart(), currentProduct, selectedOptions, quantity);
      window.localStorage.setItem(cartStorageKey, JSON.stringify(next));
      setBagCount(bagItemCount(Object.values(next)));
      setNotice(t("{name} added to your bag.", { name: t(product.name) }));
      setError("");
    } catch (error) {
      setError(error instanceof ProductStockLimitError
        ? error.translated(t)
        : error instanceof Error ? error.message : t("Your browser couldn't save this selection."));
    }
  }

  if (error && !product) {
    return (
      <main className="detail-not-found">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesob</span><span className="brand-am" lang="am">መሶብ</span>
        </a>
        <div><p className="eyebrow">{t("A little detour")}</p><h1>{t("We can't find")}<br /><em>{t("that gift.")}</em></h1><p>{error}</p><a className="button button-dark" href="/">{t("Back to the shop")} <span>↗</span></a></div>
      </main>
    );
  }

  if (!product) {
    return <main className="detail-loading"><span className="ethiopian-color-band" /><p>{t("Finding your little something…")}</p></main>;
  }

  const shownImage = images[activeImage] || product.image;
  const showsVideo = isVideoSource(shownImage);
  // The chosen size's own stock, when sizes count their own; else the product's.
  const stockQuantity = stockFor(product, selectedOptions);
  const byKg = soldByAmount(product);
  // The chosen size's own price, or the product's.
  const unitPrice = priceFor(product, selectedOptions);
  const step = quantityStep(product);
  // Most a customer can choose at once: 20 pieces, or 100 kg, and never more than the stock.
  const maxQuantity = Math.floor(roundQuantity(Math.min(byKg ? 100 : 20, stockQuantity) / step)) * step;
  const kgPresets = byKg ? presetsFor(product).filter((kg) => kg >= step && kg <= maxQuantity + 1e-9 && Math.abs(kg / step - Math.round(kg / step)) < 1e-9) : [];

  return (
    <main className="product-detail-page">
      <SiteHeader active="shop" bagCount={bagCount} />

      <div className="ethiopian-color-band" aria-hidden="true" />
      <div className="detail-breadcrumb"><a href="/">{t("Home")}</a><span>/</span><a href="/#shop">{t("Gifts")}</a><span>/</span><span>{t(product.category)}</span></div>

      <section className="detail-hero">
        <div className="detail-gallery">
          <div className="detail-main-image" style={{ backgroundColor: product.color }}>
            <ProductMedia key={shownImage} src={shownImage} alt={t("{name}, view {number}", { name: t(product.name), number: activeImage + 1 })} video="loop" />
            {product.tag && <span className="detail-tag">{t(product.tag)}</span>}
            <span className="detail-image-count">{String(activeImage + 1).padStart(2, "0")} <i>/</i> {String(images.length).padStart(2, "0")}</span>
            <button type="button" className="detail-zoom-button" onClick={() => setZoomOpen(true)} aria-label={showsVideo ? t("Play the video with sound") : t("Zoom product image")}>{showsVideo ? "▶" : "⌕"} <span>{showsVideo ? t("Play with sound") : t("Zoom")}</span></button>
          </div>
          {images.length > 1 && (
            <div className="detail-thumbnails" aria-label={t("Product images")}>
              {images.map((image, index) => (
                <button
                  type="button"
                  className={`${index === activeImage ? "active" : ""}${isVideoSource(image) ? " is-video" : isGifSource(image) ? " is-gif" : ""}`}
                  key={image}
                  onClick={() => { setActiveImage(index); setZoomOpen(false); }}
                  aria-label={image === product.animation ? t("See every side (moving picture)") : isVideoSource(image) ? t("View video {number}", { number: index + 1 }) : t("View image {number}", { number: index + 1 })}
                  aria-pressed={index === activeImage}
                >
                  <ProductMedia src={image} alt="" />
                </button>
              ))}
            </div>
          )}
          <div className="detail-photo-note"><span>✳</span> {t("A thoughtful find, ready to be gifted")}</div>
        </div>

        <div className="detail-copy">
          <div className="detail-origin"><span>{t("GOOD THINGS, THOUGHTFULLY GATHERED")}</span><i /></div>
          <p className="detail-category">{t(product.category)}</p>
          <h1>{t(product.name)}</h1>
          {product.seller && <p className="detail-seller">{product.sellerId ? <a href={sellerLink(product.sellerId)}>{t("Sold by {name}", { name: product.seller })} →</a> : t("Sold by {name}", { name: product.seller })} <RatingMark rating={product.rating} /></p>}
          <div className="detail-price-row"><span className="detail-price">{price(unitPrice)}{priceUnitLabel(product) && <small className="price-unit"> {t(priceUnitLabel(product))}</small>}</span><RegularPrice item={product} price={price} /><SaleBadge item={product} /><span className={`detail-stock-status${stockQuantity <= 0 ? " sold-out" : ""}`}>{stockQuantity <= 0 ? t("Sold out") : t("{count} in stock", { count: formatQuantity(stockQuantity, product.saleUnit) })}</span><span className="detail-tax-note">{t("Taxes calculated at checkout")}</span></div>
          <p className="detail-description">{t(product.description)} {t("Chosen with care, wrapped with intention, and ready to make somebody's day.")}</p>

          {product.colors && product.colors.length > 0 && (
            <fieldset className="variant-group color-variant-group">
              <legend>{t("Color")} <span>{selectedOptions.Color && t(selectedOptions.Color)}</span></legend>
              <div className="color-options">
                {product.colors.map((color) => (
                  <button
                    type="button"
                    className={`color-option${selectedOptions.Color === color.name ? " selected" : ""}`}
                    key={color.name}
                    onClick={() => chooseOption("Color", color.name)}
                    aria-label={t(color.name)}
                    aria-pressed={selectedOptions.Color === color.name}
                  >
                    <i style={{ backgroundColor: color.hex }} />
                    <span>{t(color.name)}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {product.sizes && product.sizes.length > 0 && (
            <fieldset className="variant-group">
              <legend>{t("Size")} <span>{selectedOptions.Size}</span></legend>
              <div className="size-options">
                {product.sizes.map((size) => (
                  <button
                    type="button"
                    className={[selectedOptions.Size === size ? "selected" : "", product.sizeStock?.[size] === 0 ? "sold-out" : ""].filter(Boolean).join(" ")}
                    title={product.sizeStock?.[size] === 0 ? t("Sold out") : undefined}
                    key={size}
                    onClick={() => chooseOption("Size", size)}
                    aria-pressed={selectedOptions.Size === size}
                  >{size}{product.sizePrices?.[size] !== undefined && <small className="size-price"> · {price(priceFor(product, { Size: size }))}</small>}</button>
                ))}
              </div>
            </fieldset>
          )}

          {byKg && stockQuantity > 0 && (
            <fieldset className="variant-group weight-group">
              <legend>{t("How much?")} <span>{formatQuantity(quantity, product.saleUnit)} · {price(lineTotal(unitPrice, quantity))}</span></legend>
              <div className="size-options weight-options">
                {kgPresets.map((kg) => (
                  <button type="button" key={kg} className={Math.abs(quantity - kg) < 1e-9 ? "selected" : ""} aria-pressed={Math.abs(quantity - kg) < 1e-9} onClick={() => setQuantity(kg)}>
                    {formatQuantity(kg, product.saleUnit)}
                  </button>
                ))}
              </div>
              <small className="weight-hint">{t("{price} {per} × {weight} = {total}", { price: price(unitPrice), per: t(priceUnitLabel(product)), weight: formatQuantity(quantity, product.saleUnit), total: price(lineTotal(unitPrice, quantity)) })}</small>
            </fieldset>
          )}

          <div className="detail-purchase-row">
            <div className={`detail-quantity${byKg ? " detail-quantity-kg" : ""}`} aria-label={byKg ? t("Choose how much") : t("Choose quantity")}>
              <button type="button" aria-label={byKg ? t("Less") : t("Decrease quantity")} disabled={quantity <= step + 1e-9} onClick={() => setQuantity((current) => roundQuantity(Math.max(step, current - step)))}>−</button>
              <span>{byKg ? formatQuantity(quantity, product.saleUnit) : quantity}</span>
              <button type="button" aria-label={byKg ? t("More") : t("Increase quantity")} disabled={stockQuantity <= 0 || quantity >= maxQuantity - 1e-9} onClick={() => setQuantity((current) => roundQuantity(Math.min(maxQuantity, current + step)))}>+</button>
            </div>
            <button type="button" className="button button-dark detail-add-button" disabled={stockQuantity <= 0} onClick={addToBag}>{stockQuantity <= 0 ? t("Sold out") : t("Add to bag")} <span>↗</span></button>
            <ShareButton kind="product" id={product.id} name={t(product.name)} price={`${price(unitPrice)}${priceUnitLabel(product) ? ` ${t(priceUnitLabel(product))}` : ""}`} color={selectedOptions.Color} />
          </div>
          {notice && <div className="detail-notice" role="status">{notice}<a href="/?bag=1">{t("View bag")} →</a></div>}
          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="detail-delivery-note">
            <span>✦</span>
            <p><b>{t("Sending it straight to them?")}</b><br />{t("Add their address and phone at checkout. Include a password-protected video gift QR, too.")}</p>
          </div>
          <div className="detail-culture-note">
            <span className="woven-mark" aria-hidden="true">◇</span>
            <p>{t("Woven tilet borders, like the ones on Habesha clothes, reimagined for Mesob.")}</p>
          </div>
        </div>
      </section>

      <section className="detail-story-strip">
        <span className="ethiopian-color-band" />
        <p>{t("Thoughtful gifting, with a little more meaning.")}</p>
        <a href="/#story">{t("Add a personal video or voice note")} <span>↗</span></a>
      </section>

      {product.seller && <ProductReviews productId={product.id} rating={product.rating} />}
      <section className="related-section">
        <div className="related-heading">
          <div><p className="eyebrow">{t("A few more lovely things")}</p><h2>{t("More to make them")} <em>{t("smile.")}</em></h2></div>
          <span>{t("SIMILAR PICKS")} · {t(product.category).toUpperCase()}</span>
        </div>
        <div className="related-grid">
          {relatedProducts.map((related) => (
            <a className="related-card" href={`/product/${related.id}`} key={related.id}>
              <div style={{ backgroundColor: related.color }}><ProductMedia src={related.image} alt={t(related.name)} loading="lazy" video="loop" /></div>
              <span>{t(related.category)}</span>
              <h3>{t(related.name)}</h3>
              <b>{price(related.price)}{priceUnitLabel(related) && <small className="price-unit"> {t(priceUnitLabel(related))}</small>} <RegularPrice item={related} price={price} /></b>
            </a>
          ))}
        </div>
      </section>

      <footer className="detail-footer">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesob</span><span className="brand-am" lang="am">መሶብ</span>
        </a>
        <span>{t("Good things, thoughtfully gathered.")}</span>
        <a href="/#shop">{t("Back to all gifts")} ↑</a>
      </footer>

      {zoomOpen && (
        <div className="image-zoom-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setZoomOpen(false);
        }}>
          <section className="image-zoom-viewer" role="dialog" aria-modal="true" aria-label={t("{name} enlarged image", { name: t(product.name) })}>
            <button type="button" className="image-zoom-close" onClick={() => setZoomOpen(false)} aria-label={t("Close image zoom")}>×</button>
            <ProductMedia src={shownImage} alt={t("{name}, enlarged view", { name: t(product.name) })} video="controls" />
            <p>{t(product.name)}{selectedOptions.Color ? ` · ${t(selectedOptions.Color)}` : ""}</p>
          </section>
        </div>
      )}
    </main>
  );
}
