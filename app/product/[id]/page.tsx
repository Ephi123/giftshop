"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import SiteHeader from "../../components/SiteHeader";
import {
  addProductToCart,
  cartStorageKey,
  defaultProductOptions,
  getProductStock,
  readCart,
  sortProductsByNewest,
} from "../../lib/shop";
import { usePricing } from "../../lib/usePricing";
import type { Product } from "../../lib/shop";

export default function ProductDetailPage() {
  const { price } = usePricing();
  const params = useParams<{ id: string }>();
  const [products, setProducts] = useState<Product[]>([]);
  const [bagCount, setBagCount] = useState<number | undefined>(undefined);
  useEffect(() => {
    try {
      setBagCount(Object.values(readCart()).reduce((sum, line) => sum + line.quantity, 0));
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
          throw new Error("The product catalog couldn't be loaded.");
        }
        if (!productResponse.ok) throw new Error("This gift is no longer available.");
        if (!active) return;
        const currentProduct = selected as Product;
        setProducts(catalog as Product[]);
        setProduct(currentProduct);
        setSelectedOptions(defaultProductOptions(currentProduct));
        setActiveImage(0);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "This product couldn't be loaded.");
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
    setQuantity((current) => Math.min(current, Math.max(1, getProductStock(product))));
  }, [product]);

  const images = useMemo(() => {
    if (!product) return [];
    const colorImages = product.colors?.find((color) => color.name === selectedOptions.Color)?.images;
    const productImages = colorImages?.length ? colorImages : [product.image, ...(product.gallery || [])];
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
  }

  async function addToBag() {
    if (!product) return;
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}`);
      if (!response.ok) throw new Error("This product is no longer available.");
      const currentProduct = await response.json() as Product;
      const next = addProductToCart(readCart(), currentProduct, selectedOptions, quantity);
      window.localStorage.setItem(cartStorageKey, JSON.stringify(next));
      setBagCount(Object.values(next).reduce((sum, line) => sum + line.quantity, 0));
      setNotice(`${product.name} added to your bag.`);
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Your browser couldn't save this selection.");
    }
  }

  if (error && !product) {
    return (
      <main className="detail-not-found">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <div><p className="eyebrow">A little detour</p><h1>We can&apos;t find<br /><em>that gift.</em></h1><p>{error}</p><a className="button button-dark" href="/">Back to the shop <span>↗</span></a></div>
      </main>
    );
  }

  if (!product) {
    return <main className="detail-loading"><span className="ethiopian-color-band" /><p>Finding your little something…</p></main>;
  }

  const stockQuantity = getProductStock(product);

  return (
    <main className="product-detail-page">
      <SiteHeader active="shop" bagCount={bagCount} />

      <div className="ethiopian-color-band" aria-label="Ethiopian-inspired green, gold, and red accent" />
      <div className="detail-breadcrumb"><a href="/">Home</a><span>/</span><a href="/#shop">Gifts</a><span>/</span><span>{product.category}</span></div>

      <section className="detail-hero">
        <div className="detail-gallery">
          <div className="detail-main-image" style={{ backgroundColor: product.color }}>
            <img key={images[activeImage] || product.image} src={images[activeImage] || product.image} alt={`${product.name}, view ${activeImage + 1}`} />
            {product.tag && <span className="detail-tag">{product.tag}</span>}
            <span className="detail-image-count">{String(activeImage + 1).padStart(2, "0")} <i>/</i> {String(images.length).padStart(2, "0")}</span>
            <button type="button" className="detail-zoom-button" onClick={() => setZoomOpen(true)} aria-label="Zoom product image">⌕ <span>Zoom</span></button>
          </div>
          {images.length > 1 && (
            <div className="detail-thumbnails" aria-label="Product images">
              {images.map((image, index) => (
                <button
                  type="button"
                  className={index === activeImage ? "active" : ""}
                  key={image}
                  onClick={() => { setActiveImage(index); setZoomOpen(false); }}
                  aria-label={`View image ${index + 1}`}
                  aria-pressed={index === activeImage}
                >
                  <img src={image} alt="" />
                </button>
              ))}
            </div>
          )}
          <div className="detail-photo-note"><span>✳</span> A thoughtful find, ready to be gifted</div>
        </div>

        <div className="detail-copy">
          <div className="detail-origin"><span>GOOD THINGS, THOUGHTFULLY GATHERED</span><i /></div>
          <p className="detail-category">{product.category}</p>
          <h1>{product.name}</h1>
          <div className="detail-price-row"><span className="detail-price">{price(product.price)}</span><span className={`detail-stock-status${stockQuantity === 0 ? " sold-out" : ""}`}>{stockQuantity === 0 ? "Sold out" : `${stockQuantity} in stock`}</span><span className="detail-tax-note">Taxes calculated at checkout</span></div>
          <p className="detail-description">{product.description} Chosen with care, wrapped with intention, and ready to make somebody&apos;s day.</p>

          {product.colors && product.colors.length > 0 && (
            <fieldset className="variant-group color-variant-group">
              <legend>Color <span>{selectedOptions.Color}</span></legend>
              <div className="color-options">
                {product.colors.map((color) => (
                  <button
                    type="button"
                    className={`color-option${selectedOptions.Color === color.name ? " selected" : ""}`}
                    key={color.name}
                    onClick={() => chooseOption("Color", color.name)}
                    aria-label={color.name}
                    aria-pressed={selectedOptions.Color === color.name}
                  >
                    <i style={{ backgroundColor: color.hex }} />
                    <span>{color.name}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {product.sizes && product.sizes.length > 0 && (
            <fieldset className="variant-group">
              <legend>Size <span>{selectedOptions.Size}</span></legend>
              <div className="size-options">
                {product.sizes.map((size) => (
                  <button
                    type="button"
                    className={selectedOptions.Size === size ? "selected" : ""}
                    key={size}
                    onClick={() => chooseOption("Size", size)}
                    aria-pressed={selectedOptions.Size === size}
                  >{size}</button>
                ))}
              </div>
            </fieldset>
          )}

          <div className="detail-purchase-row">
            <div className="detail-quantity" aria-label="Choose quantity">
              <button type="button" aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => setQuantity((current) => Math.max(1, current - 1))}>−</button>
              <span>{quantity}</span>
              <button type="button" aria-label="Increase quantity" disabled={stockQuantity === 0 || quantity >= Math.min(20, stockQuantity)} onClick={() => setQuantity((current) => Math.min(20, stockQuantity, current + 1))}>+</button>
            </div>
            <button type="button" className="button button-dark detail-add-button" disabled={stockQuantity === 0} onClick={addToBag}>{stockQuantity === 0 ? "Sold out" : "Add to bag"} <span>↗</span></button>
          </div>
          {notice && <div className="detail-notice" role="status">{notice}<a href="/?bag=1">View bag →</a></div>}
          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="detail-delivery-note">
            <span>✦</span>
            <p><b>Sending it straight to them?</b><br />Add their address and phone at checkout. Include a password-protected video gift QR, too.</p>
          </div>
          <div className="detail-culture-note">
            <span className="woven-mark" aria-hidden="true">◇</span>
            <p>A warm palette inspired by Ethiopia&apos;s green, gold, and red — reimagined for Mesbo.</p>
          </div>
        </div>
      </section>

      <section className="detail-story-strip">
        <span className="ethiopian-color-band" />
        <p>Thoughtful gifting, with a little more meaning.</p>
        <a href="/#story">Add a personal video or voice note <span>↗</span></a>
      </section>

      <section className="related-section">
        <div className="related-heading">
          <div><p className="eyebrow">A few more lovely things</p><h2>More to make them <em>smile.</em></h2></div>
          <span>SIMILAR PICKS · {product.category.toUpperCase()}</span>
        </div>
        <div className="related-grid">
          {relatedProducts.map((related) => (
            <a className="related-card" href={`/product/${related.id}`} key={related.id}>
              <div style={{ backgroundColor: related.color }}><img src={related.image} alt={related.name} loading="lazy" /></div>
              <span>{related.category}</span>
              <h3>{related.name}</h3>
              <b>{price(related.price)}</b>
            </a>
          ))}
        </div>
      </section>

      <footer className="detail-footer">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span>Good things, thoughtfully gathered.</span>
        <a href="/#shop">Back to all gifts ↑</a>
      </footer>

      {zoomOpen && (
        <div className="image-zoom-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setZoomOpen(false);
        }}>
          <section className="image-zoom-viewer" role="dialog" aria-modal="true" aria-label={`${product.name} enlarged image`}>
            <button type="button" className="image-zoom-close" onClick={() => setZoomOpen(false)} aria-label="Close image zoom">×</button>
            <img src={images[activeImage] || product.image} alt={`${product.name}, enlarged view`} />
            <p>{product.name}{selectedOptions.Color ? ` · ${selectedOptions.Color}` : ""}</p>
          </section>
        </div>
      )}
    </main>
  );
}
