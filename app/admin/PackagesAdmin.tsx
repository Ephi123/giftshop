"use client";

import { useCallback, useEffect, useState } from "react";
import PackageForm from "../components/PackageForm";
import ProductMedia from "../components/ProductMedia";
import { readApiError } from "../components/form";
import { describeGiftFit } from "../lib/giftFinder";
import { formatPrice, type Product } from "../lib/shop";
import type { ShopPackage } from "../lib/packages";
import { formatQuantity } from "../lib/units";

// Admin → Packages: ready-made mixes such as an Asbeza package (tef, shiro, berbere)
// or a Valentine package (roses, candle, chocolate), with a package price. An Asbeza-
// style package can let customers enter a budget; the amounts then scale to fit it.

export default function PackagesAdmin({ products }: { products: Product[] }) {
  const [packages, setPackages] = useState<ShopPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ShopPackage | null>(null);
  const [formRound, setFormRound] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/packages?admin=1", { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The packages could not be loaded."));
      setPackages(await response.json() as ShopPackage[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The packages could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function startNew() {
    setEditing(null);
    setFormRound((round) => round + 1);
    setError("");
    setNotice("");
    document.getElementById("package-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function edit(pkg: ShopPackage) {
    setEditing(pkg);
    setError("");
    setNotice("");
    document.getElementById("package-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function saved(name: string, active: boolean) {
    setNotice(editing ? `“${name}” updated.` : `“${name}” added. It's on the shop now${active ? "" : " (hidden until you show it)"}.`);
    setEditing(null);
    setFormRound((round) => round + 1);
    void load();
  }

  async function patch(pkg: ShopPackage, body: Record<string, unknown>, failure: string) {
    setError("");
    const response = await fetch(`/api/packages/${pkg.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) setError(await readApiError(response, failure));
    await load();
  }

  async function remove(pkg: ShopPackage) {
    if (!window.confirm(`Delete “${pkg.name}”? Orders that had it keep their own list of what was in it.`)) return;
    setError("");
    const response = await fetch(`/api/packages/${pkg.id}`, { method: "DELETE" });
    if (!response.ok) setError(await readApiError(response, "The package could not be deleted."));
    else setNotice(`“${pkg.name}” deleted.`);
    if (editing?.id === pkg.id) startNew();
    await load();
  }

  return (
    <section className="word-cards-admin packages-admin" aria-label="Packages">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Ready-made mixes</p>
          <h2>Packages</h2>
          <p>Mix products into a package with one price, such as an Asbeza package (tef, shiro, berbere) or a Valentine package (roses, candle, chocolate). Customers can also make their own on the shop.</p>
        </div>
        <button type="button" className="button button-dark" onClick={startNew}>Add a package <span>+</span></button>
      </div>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="admin-products-layout">
        <div className="admin-product-list">
          {loading && <p className="word-card-empty">Loading packages…</p>}
          {!loading && packages.length === 0 && <p className="word-card-empty">No packages yet. The packages section is hidden on the shop until you add one.</p>}
          {packages.map((pkg, index) => {
            const unavailable = pkg.items.filter((item) => !item.available);
            return (
              <article className={`admin-product-row package-row${pkg.active ? "" : " hidden-card"}`} key={pkg.id}>
                {pkg.image ? <ProductMedia src={pkg.image} alt="" /> : <span className="word-card-swatch" aria-hidden="true">🧺</span>}
                <div className="admin-product-info">
                  <span>
                    {formatPrice(pkg.price)}
                    {pkg.allowBudget ? " · Customers can set a budget" : ""}
                    {pkg.orderCount ? ` · Ordered ${pkg.orderCount}×` : ""}{pkg.active ? "" : " · Hidden"}
                  </span>
                  <h3>{pkg.name}</h3>
                  <p>{pkg.items.map((item) => `${formatQuantity(item.quantity, item.unit)} ${item.name}`).join(" · ") || "No products (removed)"}</p>
                  <small className="gift-fit-line">{pkg.fit ? `Good for: ${describeGiftFit(pkg.fit)}` : "Good for: not set yet"}</small>
                  {unavailable.length > 0 && <small className="admin-stock-count sold-out">Not enough stock or not on sale: {unavailable.map((item) => item.name).join(", ")}</small>}
                </div>
                <div className="admin-row-actions">
                  <button type="button" onClick={() => void patch(pkg, { move: "up" }, "The package could not be moved.")} disabled={index === 0} aria-label={`Move ${pkg.name} up`}>↑</button>
                  <button type="button" onClick={() => void patch(pkg, { move: "down" }, "The package could not be moved.")} disabled={index === packages.length - 1} aria-label={`Move ${pkg.name} down`}>↓</button>
                  <button type="button" onClick={() => edit(pkg)}>Edit</button>
                  <button type="button" onClick={() => void patch(pkg, { active: !pkg.active }, "The package could not be changed.")}>{pkg.active ? "Hide" : "Show"}</button>
                  <button type="button" onClick={() => void remove(pkg)}>Delete</button>
                </div>
              </article>
            );
          })}
        </div>

        <PackageForm key={editing?.id || `new-${formRound}`} address="/api/packages" editing={editing} shown={editing?.active} products={products} links onSaved={saved} onCancel={editing ? startNew : undefined} />
      </div>
    </section>
  );
}
