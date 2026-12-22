"use client";

import { type FormEvent, useState } from "react";
import GiftFitFields from "../admin/GiftFitFields";
import { checkGiftFit, everyone, type GiftFit } from "../lib/giftFinder";
import { itemsTotal, packageLimits, type ShopPackage } from "../lib/packages";
import { formatPrice, type Product } from "../lib/shop";
import { formatQuantity, quantityStep, roundQuantity, soldByAmount, priceUnitLabel } from "../lib/units";
import PictureField from "./PictureField";
import { SubmitButton, readApiError } from "./form";
import { usePreferences } from "./Preferences";

// The one package form: the admin's (Admin → Packages) and the shop owners' (My shop → Packages).
// Products are mixed into a package with one price. An Asbeza-style package can let customers
// enter a budget; the amounts then scale to fit it.

type DraftItem = { productId: string; quantity: string };
type Draft = { name: string; description: string; image: string; tag: string; price: string; allowBudget: boolean; active: boolean; items: DraftItem[]; fit: GiftFit };

const emptyDraft: Draft = { name: "", description: "", image: "", tag: "", price: "", allowBudget: false, active: true, items: [], fit: everyone };

const draftOf = (pkg: ShopPackage, active: boolean): Draft => ({
  // Without its own picture a package shows its first product's.
  name: pkg.name, description: pkg.description, image: pkg.image === pkg.items[0]?.image ? "" : pkg.image, tag: pkg.tag || "",
  price: String(pkg.price), allowBudget: pkg.allowBudget, active,
  items: pkg.items.map((item) => ({ productId: item.productId, quantity: String(item.quantity) })),
  fit: pkg.fit ?? everyone,
});

export default function PackageForm({ address, editing, shown = true, products, links = false, hint, onSaved, onCancel }: {
  /** Where it is saved: POST here, or PATCH to /{id} under it. */
  address: string;
  editing: ShopPackage | null;
  /** Whether the package being edited is shown on the shop. */
  shown?: boolean;
  /** What can go into the package. */
  products: Product[];
  /** Whether the picture may be a link to another website (a link can show something else later). */
  links?: boolean;
  hint?: string;
  onSaved: (name: string, active: boolean) => void;
  onCancel?: () => void;
}) {
  const { t } = usePreferences();
  const [draft, setDraft] = useState<Draft>(editing ? draftOf(editing, shown) : emptyDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const byId = new Map(products.map((product) => [product.id, product]));
  const lines = draft.items.flatMap((item) => {
    const product = byId.get(item.productId);
    return product ? [{ item, product, quantity: Number(item.quantity) }] : [];
  });
  const gone = draft.items.length - lines.length;
  const total = itemsTotal(lines.filter((line) => line.quantity > 0).map((line) => ({ price: line.product.price, quantity: line.quantity })));
  const price = Number(draft.price);
  const less = total > 0 && price > 0 ? Math.round((1 - price / total) * 1000) / 10 : 0;
  const addable = products
    .filter((product) => !draft.items.some((item) => item.productId === product.id))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  const set = (change: Partial<Draft>) => { setError(""); setDraft((current) => ({ ...current, ...change })); };

  function addProduct(productId: string) {
    const product = byId.get(productId);
    if (product) set({ items: [...draft.items, { productId, quantity: String(soldByAmount(product) ? Math.max(1, quantityStep(product)) : 1) }] });
  }

  function step(product: Product, direction: 1 | -1) {
    const unit = quantityStep(product);
    set({ items: draft.items.map((item) => (item.productId === product.id
      ? { ...item, quantity: String(roundQuantity(Math.max(unit, (Number(item.quantity) || 0) + direction * unit))) }
      : item)) });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!draft.name.trim()) return setError("Give the package a name.");
    if (!lines.length) return setError("Add at least one product to the package.");
    if (!(price > 0)) return setError("Enter the package price.");
    const checkedFit = checkGiftFit(draft.fit);
    if ("error" in checkedFit) return setError(checkedFit.error);
    setSaving(true);
    try {
      const response = await fetch(editing ? `${address}/${editing.id}` : address, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, price, items: lines.map((line) => ({ productId: line.product.id, quantity: line.quantity })) }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The package could not be saved."));
      onSaved(draft.name.trim(), draft.active);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The package could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="product-editor" id="package-editor" onSubmit={(event) => void save(event)} noValidate>
      <h2>{editing ? t("Change the package") : t("New package")}</h2>
      {hint && <p className="service-hint">{hint}</p>}

      <label className="field-label">{t("Name")}
        <input value={draft.name} onChange={(event) => set({ name: event.target.value })} maxLength={packageLimits.name} placeholder={t("Asbeza package")} />
      </label>
      <label className="field-label">{t("Description")} <span>{t("OPTIONAL")}</span>
        <textarea value={draft.description} onChange={(event) => set({ description: event.target.value })} maxLength={packageLimits.description} rows={2} placeholder={t("Everything for a month of wot.")} />
      </label>

      <div className="package-items-editor">
        <span className="field-label">{t("Products in the package")}</span>
        {lines.length === 0 && <p className="word-card-empty">{t("Add the products below.")}</p>}
        {gone > 0 && <p className="form-error">{t("Products that are no longer on sale were left out. Save to keep the package without them.")}</p>}
        {lines.map(({ product, quantity }) => (
          <div className="package-item-row" key={product.id}>
            <span className="package-item-name"><b>{t(product.name)}</b><small>{formatPrice(product.price)} {t(priceUnitLabel(product) || "each")}</small></span>
            <div className="quantity-control">
              <button type="button" onClick={() => step(product, -1)} aria-label={t("Less {name}", { name: t(product.name) })}>−</button>
              <span>{formatQuantity(quantity || 0, product.saleUnit)}</span>
              <button type="button" onClick={() => step(product, 1)} aria-label={t("More {name}", { name: t(product.name) })}>+</button>
            </div>
            <button type="button" className="text-button" onClick={() => set({ items: draft.items.filter((other) => other.productId !== product.id) })}>{t("Remove")}</button>
          </div>
        ))}
        {lines.length < packageLimits.items && (
          <label className="field-label">{t("Add a product")}
            <select value="" onChange={(event) => addProduct(event.target.value)}>
              <option value="">{t("Choose a product…")}</option>
              {addable.map((product) => (
                <option key={product.id} value={product.id}>
                  {t(product.category)} · {t(product.name)} · {formatPrice(product.price)}{priceUnitLabel(product) ? ` ${t(priceUnitLabel(product))}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {total > 0 && <p className="package-items-total">{t("Bought separately:")} <b>{formatPrice(total)}</b></p>}
      </div>

      <div className="form-pair">
        <label className="field-label">{t("Package price (birr)")}
          <input type="number" inputMode="decimal" min="0.01" step="0.01" value={draft.price} onChange={(event) => set({ price: event.target.value })} />
          {total > 0 && (
            <small className="package-price-hint">
              {price > 0 && (less > 0 ? t("{percent}% less than buying separately", { percent: less }) : less < 0 ? t("{percent}% more than buying separately", { percent: -less }) : t("Same as buying separately"))}
              {" "}<button type="button" className="text-button" onClick={() => set({ price: String(Math.round(total * 0.95)) })}>{t("Use 5% off ({price})", { price: formatPrice(Math.round(total * 0.95)) })}</button>
            </small>
          )}
        </label>
        <label className="field-label">{t("Label")} <span>{t("OPTIONAL")}</span>
          <input value={draft.tag} onChange={(event) => set({ tag: event.target.value })} maxLength={packageLimits.tag} placeholder={t("Holiday pick")} />
        </label>
      </div>

      <div className="field-label">{t("Picture")} <span>{t("OPTIONAL")}</span></div>
      <PictureField value={draft.image} label={t("Add a picture")} onChange={(image) => setDraft((current) => ({ ...current, image }))} onError={setError} />
      <p className="service-hint">{t("Without one, the first product's picture shows.")}</p>
      {links && !draft.image.startsWith("data:") && (
        <label className="field-label">{t("Or a picture link")}
          <input type="url" value={draft.image} onChange={(event) => set({ image: event.target.value.trim() })} placeholder="https://…" />
        </label>
      )}

      <GiftFitFields fit={draft.fit} onChange={(fit) => setDraft((current) => ({ ...current, fit }))} />

      <label className="word-card-active">
        <input type="checkbox" checked={draft.allowBudget} onChange={(event) => set({ allowBudget: event.target.checked })} />
        <span><b>{t("Customers can set a budget")}</b> <small>{t("A customer types an amount, such as 3,000 birr, and the package grows or shrinks to fit it at the same discount.")}</small></span>
      </label>
      <label className="word-card-active">
        <input type="checkbox" checked={draft.active} onChange={(event) => set({ active: event.target.checked })} />
        <span><b>{t("Show on the shop")}</b></span>
      </label>

      {error && <p className="form-error form-error-banner" role="alert">{t(error)}</p>}
      <SubmitButton busy={saving} busyLabel={t("Saving…")} className="button button-dark">{editing ? t("Save changes") : t("Add the package")}</SubmitButton>
      {onCancel && <button type="button" className="text-button cancel-edit" onClick={onCancel}>{t("Cancel")}</button>}
    </form>
  );
}
