"use client";

import { useEffect, useState } from "react";
import ProductCard from "../components/ProductCard";
import { usePreferences } from "../components/Preferences";
import { useWishlist } from "../components/wishlist";
import { addProductToCart, cartStorageKey, ProductStockLimitError, readCart, type Product } from "../lib/shop";

// Account → Saved: the products saved with ♡, newest first, ready to add to the bag.

export default function SavedProducts() {
  const { t } = usePreferences();
  const { saved, ready } = useWishlist();
  const [catalog, setCatalog] = useState<Product[] | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    void fetch("/api/products")
      .then(async (response) => (response.ok ? ((await response.json()) as Product[]) : []))
      .then((list) => setCatalog(Array.isArray(list) ? list : []))
      .catch(() => setCatalog([]));
  }, []);

  async function add(product: Product, options: Record<string, string>) {
    setMessage("");
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}`);
      if (!response.ok) throw new Error(t("This product is no longer available."));
      const next = addProductToCart(readCart(), (await response.json()) as Product, options);
      window.localStorage.setItem(cartStorageKey, JSON.stringify(next));
      setMessage(t("{name} added to your bag.", { name: t(product.name) }));
    } catch (cause) {
      setMessage(cause instanceof ProductStockLimitError ? cause.translated(t) : cause instanceof Error ? cause.message : t("The product couldn't be added to your bag."));
    }
  }

  if (!ready || catalog === null) return <section className="account-content"><p className="dates-loading">{t("Loading…")}</p></section>;
  const order = [...saved];
  const products = catalog.filter((product) => saved.has(product.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const gone = saved.size - products.length;

  return (
    <section className="account-content saved-products">
      {products.length === 0 ? (
        <div className="orders-empty">
          <span>♡</span>
          <h3>{t("Nothing saved yet.")}</h3>
          <p>{t("Tap the ♡ on any gift to keep it here for later.")}</p>
          <a className="button button-dark" href="/#shop">{t("Find a gift")} <span>→</span></a>
        </div>
      ) : (
        <>
          <p className="saved-count">{products.length === 1 ? t("1 saved gift") : t("{count} saved gifts", { count: products.length })}{gone > 0 && ` · ${t("{count} no longer sold", { count: gone })}`}</p>
          {message && <p className="admin-notice" role="status">{message} <a href="/?bag=1">{t("Open bag")} →</a></p>}
          <div className="product-grid">
            {products.map((product, index) => <ProductCard key={product.id} product={product} index={index} onAdd={(item, options) => void add(item, options)} />)}
          </div>
        </>
      )}
    </section>
  );
}
