"use client";

import { type ChangeEvent, type FormEvent, useState } from "react";
import { compressImage } from "../admin/uploadPicture";
import { usePreferences } from "../components/Preferences";
import { CharacterCount, SubmitButton, readApiError } from "../components/form";
import { chargeInWords, checkShopProduct, shopCustomerPrice, shopLimits, shopServiceCharge, type OwnerProduct, type ShopFees } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";

type Props = {
  /** The product being changed; null for a new one. */
  editing: OwnerProduct | null;
  fees: ShopFees;
  category: string;
  onSaved: () => void;
  onCancel: () => void;
};

/** A shop owner's product: what customers read, the owner's price, the stock and photos. */
export default function ShopProductForm({ editing, fees, category, onSaved, onCancel }: Props) {
  const { t } = usePreferences();
  const [name, setName] = useState(editing?.name || "");
  const [description, setDescription] = useState(editing?.description || "");
  const [price, setPrice] = useState(editing ? String(editing.price) : "");
  const [stock, setStock] = useState(editing ? String(editing.stock) : "");
  const [images, setImages] = useState<string[]>(editing?.images || []);
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const ownerPrice = Number(price);

  async function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    setError("");
    if (images.length + files.length > shopLimits.images) return setError("Add up to 6 photos.");
    setUploading(true);
    try {
      for (const file of files) {
        const image = await compressImage(file);
        setImages((current) => [...current, image]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The photo could not be added.");
    } finally {
      setUploading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const checked = checkShopProduct({ name, description, price: Number(price), stock: stock.trim() === "" ? NaN : Number(stock), images, isActive });
    if ("error" in checked) return setError(checked.error);
    setSaving(true);
    try {
      const response = await fetch(editing ? `/api/shop-owner/products/${editing.id}` : "/api/shop-owner/products", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checked.product),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The product could not be saved."));
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The product could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="delivery-account-form service-form" onSubmit={(event) => void save(event)} noValidate>
      <h2>{editing ? t("Change {name}", { name: editing.name }) : t("New product")}</h2>
      <p className="service-hint">{t("It goes in {category}.", { category: t(category) })}</p>

      <label className="field-label">{t("Name")}
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={shopLimits.name.max} placeholder={t("e.g. Handwoven scarf")} />
      </label>
      <div className="form-pair">
        <label className="field-label">{t("Your price (birr)")}
          <input type="number" inputMode="decimal" min="1" step="any" value={price} onChange={(event) => setPrice(event.target.value)} />
          <small>{ownerPrice >= 1
            ? t("You get {price}. Customers pay {total} (Mesbo adds {charge} for its service), plus shipping.", { price: formatPrice(ownerPrice), total: formatPrice(shopCustomerPrice(ownerPrice, fees)), charge: formatPrice(shopServiceCharge(ownerPrice, fees)) })
            : t("What you get for one. Mesbo adds a service charge ({charge}); shipping is added at checkout.", { charge: chargeInWords(fees, t) })}</small>
        </label>
        <label className="field-label">{t("In stock")}
          <input type="number" inputMode="numeric" min="0" step="1" value={stock} onChange={(event) => setStock(event.target.value)} placeholder="0" />
          <small>{t("How many you have now. You can change it any time without waiting for Mesbo.")}</small>
        </label>
      </div>
      <label className="field-label">{t("Description")}
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} maxLength={shopLimits.description.max} placeholder={t("What it is, what it's made of, its size")} />
        <CharacterCount value={description} max={shopLimits.description.max} />
      </label>

      <fieldset>
        <legend>{t("Photos")}</legend>
        <p className="service-hint">{t("Up to {count}. The first one is the main photo.", { count: shopLimits.images })}</p>
        <div className="service-form-photos">
          {images.map((image, index) => (
            <div key={image.slice(-40) + index} className={index === 0 ? "main" : ""}>
              <img src={image} alt={t("Photo {number}", { number: index + 1 })} />
              <span>
                {index > 0 && <button type="button" onClick={() => setImages([image, ...images.filter((_, at) => at !== index)])}>{t("Make main")}</button>}
                <button type="button" onClick={() => setImages(images.filter((_, at) => at !== index))}>{t("Remove")}</button>
              </span>
            </div>
          ))}
          {images.length < shopLimits.images && (
            <label className="product-picture-add">
              <input type="file" accept="image/*" multiple onChange={(event) => void addPhotos(event)} disabled={uploading} />
              <i aria-hidden="true">+</i><b>{uploading ? t("Adding…") : t("Add photos")}</b>
            </label>
          )}
        </div>
      </fieldset>

      <label className="service-show"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} /> {t("Show it to customers")}</label>
      <p className="service-hint">{editing
        ? t("Changes to the name, price, description or photos are checked by Mesbo first. Until then customers can't buy it.")
        : t("Mesbo checks every new product first. You get a notification when customers can buy it.")}</p>

      {error && <p className="form-error form-error-banner" role="alert">{t(error)}</p>}
      <div className="service-form-actions">
        <SubmitButton busy={saving} busyLabel={t("Saving…")}>{t("Save")}</SubmitButton>
        <button type="button" className="button button-outline" onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </form>
  );
}
