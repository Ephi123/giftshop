"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import ProductMedia from "../components/ProductMedia";
import { readApiError } from "../components/form";
import { checkGiftFit, describeGiftFit, everyone, type GiftFit } from "../lib/giftFinder";
import GiftFitFields from "./GiftFitFields";
import { formatPrice, type Product } from "../lib/shop";
import { itemsTotal, packageLimits, type ShopPackage } from "../lib/packages";
import { formatQuantity, quantityStep, roundQuantity, soldByKg } from "../lib/units";

// Admin → Packages: ready-made mixes such as an Asbeza package (tef, shiro, berbere)
// or a Valentine package (roses, candle, chocolate), with a package price. An Asbeza-
// style package can let customers enter a budget; the amounts then scale to fit it.

type DraftItem = { productId: string; quantity: string };
type Draft = { name: string; description: string; image: string; tag: string; price: string; allowBudget: boolean; active: boolean; items: DraftItem[]; fit: GiftFit };

const emptyDraft: Draft = { name: "", description: "", image: "", tag: "", price: "", allowBudget: false, active: true, items: [], fit: everyone };

export default function PackagesAdmin({ products }: { products: Product[] }) {
  const [packages, setPackages] = useState<ShopPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ShopPackage | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [pick, setPick] = useState("");
  const [saving, setSaving] = useState(false);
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

  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const lines = draft.items.flatMap((item) => {
    const product = byId.get(item.productId);
    return product ? [{ item, product, quantity: Number(item.quantity) }] : [];
  });
  const total = itemsTotal(lines.filter((line) => line.quantity > 0).map((line) => ({ price: line.product.price, quantity: line.quantity })));
  const price = Number(draft.price);
  const saving_ = total > 0 && price > 0 ? Math.round((1 - price / total) * 1000) / 10 : 0;
  const addable = products
    .filter((product) => !draft.items.some((item) => item.productId === product.id))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  function startNew() {
    setEditing(null);
    setDraft(emptyDraft);
    setError("");
    setNotice("");
    document.getElementById("package-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function edit(pkg: ShopPackage) {
    setEditing(pkg);
    setDraft({
      name: pkg.name, description: pkg.description, image: pkg.image === pkg.items[0]?.image ? "" : pkg.image, tag: pkg.tag || "",
      price: String(pkg.price), allowBudget: pkg.allowBudget, active: pkg.active,
      items: pkg.items.map((item) => ({ productId: item.productId, quantity: String(item.quantity) })),
      fit: pkg.fit ?? everyone,
    });
    setError("");
    setNotice("");
    document.getElementById("package-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function addProduct(productId: string) {
    const product = byId.get(productId);
    if (!product) return;
    setDraft((current) => ({ ...current, items: [...current.items, { productId, quantity: String(soldByKg(product) ? Math.max(1, quantityStep(product)) : 1) }] }));
    setPick("");
  }

  function step(productId: string, direction: 1 | -1) {
    const product = byId.get(productId);
    if (!product) return;
    const unit = quantityStep(product);
    setDraft((current) => ({
      ...current,
      items: current.items.map((item) => item.productId === productId
        ? { ...item, quantity: String(roundQuantity(Math.max(unit, (Number(item.quantity) || 0) + direction * unit))) }
        : item),
    }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!draft.name.trim()) return setError("Give the package a name.");
    if (!draft.items.length) return setError("Add at least one product to the package.");
    if (!(price > 0)) return setError("Enter the package price.");
    const checkedFit = checkGiftFit(draft.fit);
    if ("error" in checkedFit) return setError(checkedFit.error);
    setSaving(true);
    try {
      const response = await fetch(editing ? `/api/packages/${editing.id}` : "/api/packages", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, price, items: draft.items.map((item) => ({ productId: item.productId, quantity: Number(item.quantity) })) }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The package could not be saved."));
      setNotice(editing ? `“${draft.name.trim()}” updated.` : `“${draft.name.trim()}” added. It's on the shop now${draft.active ? "" : " (hidden until you show it)"}.`);
      setEditing(null);
      setDraft(emptyDraft);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The package could not be saved.");
    } finally {
      setSaving(false);
    }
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

        <form className="product-editor" id="package-editor" onSubmit={save} noValidate>
          <p className="eyebrow">{editing ? "Edit the package" : "Add a new package"}</p>
          <h2>{editing ? "Update package" : "New package"}</h2>

          <label className="field-label">Name
            <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} maxLength={packageLimits.name} placeholder="Asbeza package" />
          </label>
          <label className="field-label">Description <span>OPTIONAL</span>
            <textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} maxLength={packageLimits.description} rows={2} placeholder="Everything for a month of wot." />
          </label>

          <div className="package-items-editor">
            <span className="field-label">Products in the package</span>
            {lines.length === 0 && <p className="word-card-empty">Add the products below.</p>}
            {lines.map(({ item, product }) => (
              <div className="package-item-row" key={item.productId}>
                <span className="package-item-name"><b>{product.name}</b><small>{formatPrice(product.price)}{soldByKg(product) ? " per kg" : " each"}</small></span>
                <div className="quantity-control">
                  <button type="button" onClick={() => step(item.productId, -1)} aria-label={`Less ${product.name}`}>−</button>
                  <span>{formatQuantity(Number(item.quantity) || 0, product.saleUnit)}</span>
                  <button type="button" onClick={() => step(item.productId, 1)} aria-label={`More ${product.name}`}>+</button>
                </div>
                <button type="button" className="text-button" onClick={() => setDraft({ ...draft, items: draft.items.filter((other) => other.productId !== item.productId) })}>Remove</button>
              </div>
            ))}
            {draft.items.length < packageLimits.items && (
              <label className="field-label">Add a product
                <select value={pick} onChange={(event) => addProduct(event.target.value)}>
                  <option value="">Choose a product…</option>
                  {addable.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.category} · {product.name} · {formatPrice(product.price)}{soldByKg(product) ? " / kg" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {total > 0 && <p className="package-items-total">Bought separately: <b>{formatPrice(total)}</b></p>}
          </div>

          <div className="form-pair">
            <label className="field-label">Package price (ETB, birr)
              <input type="number" inputMode="decimal" min="0.01" step="0.01" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} />
              {total > 0 && (
                <small className="package-price-hint">
                  {price > 0 ? (saving_ > 0 ? `${saving_}% less than buying separately` : saving_ < 0 ? `${-saving_}% more than buying separately` : "Same as buying separately") : ""}
                  {" "}<button type="button" className="text-button" onClick={() => setDraft({ ...draft, price: String(Math.round(total * 0.95)) })}>Use 5% off ({formatPrice(Math.round(total * 0.95))})</button>
                </small>
              )}
            </label>
            <label className="field-label">Label <span>OPTIONAL</span>
              <input value={draft.tag} onChange={(event) => setDraft({ ...draft, tag: event.target.value })} maxLength={packageLimits.tag} placeholder="Holiday pick" />
            </label>
          </div>

          <label className="field-label">Picture link <span>OPTIONAL</span>
            <input type="url" value={draft.image} onChange={(event) => setDraft({ ...draft, image: event.target.value })} placeholder="https://… (empty: the first product's photo)" />
          </label>

          <GiftFitFields fit={draft.fit} onChange={(fit) => setDraft((current) => ({ ...current, fit }))} />

          <label className="word-card-active">
            <input type="checkbox" checked={draft.allowBudget} onChange={(event) => setDraft({ ...draft, allowBudget: event.target.checked })} />
            <span><b>Customers can set a budget</b> <small>Asbeza-style: a customer types an amount (e.g. 3,000 birr) and the amounts scale to fit it, in each product's steps, at this package's discount.</small></span>
          </label>
          <label className="word-card-active">
            <input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
            <span><b>Show on the shop</b></span>
          </label>

          <button type="submit" className="button button-dark" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Add package"}</button>
          {editing && <button type="button" className="text-button cancel-edit" onClick={startNew}>Cancel editing</button>}
        </form>
      </div>
    </section>
  );
}
