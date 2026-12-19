"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "../../components/Preferences";
import PackageCard from "../../components/PackageCard";
import ProductCard from "../../components/ProductCard";
import { SellerHeader } from "../../components/Sellers";
import { ServiceCard } from "../../components/ServicesSection";
import SiteHeader from "../../components/SiteHeader";
import { readApiError } from "../../components/form";
import { saleDay } from "../../lib/holidaySale";
import { addToPackageCart, readPackageCart, savePackageCart, type PackageCartEntry } from "../../lib/packages";
import type { SellerDetails } from "../../lib/sellers";
import { ProductStockLimitError, addProductToCart, cartStorageKey, readCart, type Product } from "../../lib/shop";
import MesobLoader from "../../components/MesobLoader";

/** Bag badge: pieces count one each; a weighed line (e.g. 2.5 kg) counts as one. */
const countBag = () => Object.values(readCart()).reduce((sum, line) => sum + (Number.isInteger(line.quantity) ? line.quantity : 1), 0)
  + readPackageCart().reduce((sum, entry) => sum + entry.quantity, 0);

/** A shop's or service business's own page: who they are, and everything customers can buy from them. */
export default function SellerView({ id }: { id: string }) {
  const { t, lang, calendar } = usePreferences();
  const [seller, setSeller] = useState<SellerDetails | null>(null);
  const [error, setError] = useState("");
  const [bagCount, setBagCount] = useState<number>();
  const [added, setAdded] = useState("");
  const [addError, setAddError] = useState("");

  useEffect(() => {
    let active = true;
    try { setBagCount(countBag()); } catch { /* A bag that can't be read shows no number. */ }
    (async () => {
      const response = await fetch(`/api/sellers/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The shops could not be loaded."));
      if (active) setSeller(await response.json() as SellerDetails);
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "The shops could not be loaded."); });
    return () => { active = false; };
  }, [id]);

  async function add(product: Product, options: Record<string, string>) {
    setAdded("");
    setAddError("");
    try {
      // Read again, so the bag never holds more than what's left.
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}`);
      if (!response.ok) throw new Error(t("This product is no longer available."));
      const next = addProductToCart(readCart(), await response.json() as Product, options);
      window.localStorage.setItem(cartStorageKey, JSON.stringify(next));
      setBagCount(countBag());
      setAdded(t("{name} added to your bag.", { name: t(product.name) }));
    } catch (cause) {
      setAddError(cause instanceof ProductStockLimitError ? cause.translated(t) : cause instanceof Error ? cause.message : t("The product couldn't be added to your bag."));
    }
  }

  function addPackage(entry: PackageCartEntry) {
    setAdded("");
    setAddError("");
    try {
      savePackageCart(addToPackageCart(readPackageCart(), entry));
      setBagCount(countBag());
      setAdded(t("{name} added to your bag.", { name: t(entry.name) }));
    } catch {
      setAddError(t("The product couldn't be added to your bag."));
    }
  }

  return (
    <main className="portal-shell seller-page">
      <SiteHeader active="sellers" bagCount={bagCount} />
      {error ? (
        <div className="orders-empty"><span>🛍</span><h3>{t(error)}</h3><a className="button button-dark" href="/sellers">{t("See all shops")} <span>→</span></a></div>
      ) : !seller ? (
        <div className="orders-empty"><MesobLoader /></div>
      ) : (
        <>
          <SellerHeader seller={seller} />
          {seller.sale && (
            <p className="service-sale-note seller-sale">🏷 <b>{lang === "am" && seller.sale.nameAm ? seller.sale.nameAm : t(seller.sale.name)}</b> · {t("{percent}% off", { percent: seller.sale.percent })} {t("until {date}", { date: saleDay(seller.sale.endsOn, lang, calendar) })}</p>
          )}
          {seller.packages.length > 0 && (
            <section className="seller-items">
              <h2>{t("Packages")}</h2>
              <div className="package-grid">{seller.packages.map((pkg) => <PackageCard key={pkg.id} pkg={pkg} showSeller={false} onAdd={addPackage} />)}</div>
            </section>
          )}
          <section className="seller-items">
            <h2>{seller.kind === "shop" ? t("Products") : t("Services")}</h2>
            {seller.items === 0
              ? <p>{t("Nothing for sale right now. Check back soon.")}</p>
              : seller.kind === "shop"
                ? <div className="product-grid">{seller.products.map((product, index) => <ProductCard key={product.id} product={product} index={index} showSeller={false} onAdd={(item, options) => void add(item, options)} />)}</div>
                : <div className="package-grid">{seller.services.map((service) => <ServiceCard key={service.id} service={service} showSeller={false} />)}</div>}
          </section>
        </>
      )}
      {(added || addError) && (
        <p className={`seller-bag-notice${addError ? " failed" : ""}`} role={addError ? "alert" : "status"}>
          {added || addError} {added && <a href="/?bag=1">{t("View bag")} →</a>}
        </p>
      )}
      <footer className="portal-footer"><a href="/sellers">← {t("See all shops")}</a><span>Mesob · መሶብ</span></footer>
    </main>
  );
}
