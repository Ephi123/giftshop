"use client";

import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";
import { uploadPicture } from "../admin/uploadPicture";
import { pictureFileTypes } from "../admin/ProductPictures";
import LocationPicker, { type FoundAddress } from "../components/LocationPicker";
import { usePreferences } from "../components/Preferences";
import ProductMedia from "../components/ProductMedia";
import { CharacterCount, SubmitButton, readApiError } from "../components/form";
import { checkService, serviceLimits, weekDays, type OwnerService } from "../lib/services";
import { formatPrice, type Product } from "../lib/shop";
import { isVideoSource, productMediaLimits } from "../lib/productMedia";
import { limits } from "../lib/validation";

type Props = {
  /** The service being changed; null for a new one. */
  editing: OwnerService | null;
  /** A package of the owner's services, or one service. */
  isPackage: boolean;
  /** The owner's services, to choose from and to start a new one at the same place. */
  services: OwnerService[];
  onSaved: () => void;
  onCancel: () => void;
};

export default function ServiceForm({ editing, isPackage, services, onSaved, onCancel }: Props) {
  const { t } = usePreferences();
  // A new service starts at the place and hours of the last one.
  const base = editing || services[0];
  const [name, setName] = useState(editing?.name || "");
  const [description, setDescription] = useState(editing?.description || "");
  const [price, setPrice] = useState(editing ? String(editing.price) : "");
  const [images, setImages] = useState<string[]>(editing?.images || []);
  const [included, setIncluded] = useState<string[]>(editing?.includes.map((part) => part.id) || []);
  const [addressLine1, setAddressLine1] = useState(base?.addressLine1 || "");
  const [city, setCity] = useState(base?.city || "Addis Ababa");
  const [region, setRegion] = useState(base?.region || "");
  const [pin, setPin] = useState(base ? { latitude: base.latitude, longitude: base.longitude } : null);
  const [openDays, setOpenDays] = useState<number[]>(base?.openDays || [1, 2, 3, 4, 5, 6]);
  const [openFrom, setOpenFrom] = useState(base?.openFrom || "09:00");
  const [openTo, setOpenTo] = useState(base?.openTo || "18:00");
  const [duration, setDuration] = useState(editing?.durationMinutes ? String(editing.durationMinutes) : "");
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  // Shop products offered with it; customers may add them when they book, or not.
  const [productIds, setProductIds] = useState<string[]>(editing?.productIds || []);
  const [shopProducts, setShopProducts] = useState<Product[] | null>(null);
  const [productSearch, setProductSearch] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/products")
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active) setShopProducts(Array.isArray(value) ? value as Product[] : []); })
      .catch(() => { if (active) setShopProducts([]); });
    return () => { active = false; };
  }, []);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const choices = services.filter((service) => !service.includes.length && service.id !== editing?.id);
  const separately = choices.filter((service) => included.includes(service.id)).reduce((sum, service) => sum + service.price, 0);

  async function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    setError("");
    if (images.length + files.length > serviceLimits.images) {
      setError(`Add up to ${serviceLimits.images} photos.`);
      return;
    }
    setUploading(true);
    try {
      // Photos are made smaller here; videos (up to 45 seconds) and GIFs are uploaded as they are.
      for (const file of files) {
        const image = await uploadPicture(file);
        // The main picture stays a photo: lists show it as one.
        setImages((current) => current.length === 0 && isVideoSource(image) ? [image] : [...current, image]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The photo could not be added.");
    } finally {
      setUploading(false);
    }
  }

  function fillAddress(found: FoundAddress) {
    setAddressLine1((current) => current.trim() || found.addressLine1.slice(0, limits.addressLine1.max));
    setRegion((current) => current.trim() || found.region.slice(0, limits.region.max));
    if (found.city) setCity((current) => (current.trim() && current !== "Addis Ababa" ? current : found.city.slice(0, limits.city.max)));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const draft = {
      // A video added first steps back for the first photo: the main picture is a photo.
      name, description, price: Number(price), images: isVideoSource(images[0] ?? "") ? [...images.filter((image) => !isVideoSource(image)), ...images.filter(isVideoSource)] : images, isPackage, includedServiceIds: isPackage ? included : [],
      addressLine1, city, region, latitude: pin?.latitude, longitude: pin?.longitude,
      openDays, openFrom, openTo, durationMinutes: duration.trim() ? Number(duration) : null, isActive,
      // A product taken out of the shop since is left out.
      productIds: shopProducts ? productIds.filter((id) => shopProducts.some((product) => product.id === id)) : productIds,
    };
    const checked = checkService(draft);
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(editing ? `/api/service-owner/services/${editing.id}` : "/api/service-owner/services", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...checked.service, isPackage }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The service could not be saved."));
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The service could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((value) => value !== item) : [...list, item]);

  return (
    <form className="delivery-account-form service-form" onSubmit={(event) => void save(event)} noValidate>
      <h2>{editing ? t("Change {name}", { name: editing.name }) : isPackage ? t("New service package") : t("New service")}</h2>

      <div className="form-pair">
        <label className="field-label">{t("Name")}
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={serviceLimits.name.max} placeholder={isPackage ? t("e.g. Full spa day") : t("e.g. Swedish massage")} />
        </label>
        <label className="field-label">{t("Your price (birr)")}
          <input type="number" inputMode="decimal" min="1" step="any" value={price} onChange={(event) => setPrice(event.target.value)} />
          <small>{t("What you get, and what customers see. Mesob adds its charge at checkout.")}</small>
          {isPackage && separately > 0 && <small>{t("Bought one by one: {amount}", { amount: formatPrice(separately) })}</small>}
        </label>
      </div>

      {isPackage && (
        <fieldset>
          <legend>{t("Services in this package")}</legend>
          <div className="service-chips">
            {choices.map((service) => (
              <button type="button" key={service.id} className={included.includes(service.id) ? "selected" : ""} aria-pressed={included.includes(service.id)} onClick={() => setIncluded((current) => toggle(current, service.id))}>
                {included.includes(service.id) ? "✓ " : "+ "}{service.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <label className="field-label">{t("Description")}
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} maxLength={serviceLimits.description.max} placeholder={t("What they get, and what makes it special")} />
        <CharacterCount value={description} max={serviceLimits.description.max} />
      </label>

      <fieldset>
        <legend>{t("Photos")}</legend>
        <p className="service-hint">{t("Up to {count}. The first one is the main photo. You can also add videos of up to {seconds} seconds.", { count: serviceLimits.images, seconds: productMediaLimits.videoSeconds })}</p>
        <div className="service-form-photos">
          {images.map((image, index) => (
            <div key={image.slice(-40) + index} className={index === 0 ? "main" : ""}>
              <ProductMedia src={image} alt={t("Photo {number}", { number: index + 1 })} video="loop" />
              <span>
                {index > 0 && !isVideoSource(image) && <button type="button" onClick={() => setImages([image, ...images.filter((_, at) => at !== index)])}>{t("Make main")}</button>}
                <button type="button" onClick={() => setImages(images.filter((_, at) => at !== index))}>{t("Remove")}</button>
              </span>
            </div>
          ))}
          {images.length < serviceLimits.images && (
            <label className="product-picture-add">
              <input type="file" accept={pictureFileTypes} multiple onChange={(event) => void addPhotos(event)} disabled={uploading} />
              <i aria-hidden="true">+</i><b>{uploading ? t("Adding…") : t("Add photos or a video")}</b>
            </label>
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("Where is it?")}</legend>
        <p className="service-hint">{t("Pin the exact door: customers and any gifts come here.")}</p>
        <div className="location-field"><LocationPicker value={pin} onChange={setPin} onAddressFound={fillAddress} /></div>
        <label className="field-label">{t("Street address or landmark")}
          <input value={addressLine1} onChange={(event) => setAddressLine1(event.target.value)} maxLength={limits.addressLine1.max} placeholder={t("e.g. Bole, near Edna Mall")} />
        </label>
        <div className="form-pair">
          <label className="field-label">{t("City")}
            <input value={city} onChange={(event) => setCity(event.target.value)} maxLength={limits.city.max} />
          </label>
          <label className="field-label">{t("Sub-city / region")}
            <input value={region} onChange={(event) => setRegion(event.target.value)} maxLength={limits.region.max} placeholder={t("e.g. Bole")} />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("When are you open?")}</legend>
        <div className="service-chips">
          {weekDays.map((day, index) => (
            <button type="button" key={day} className={openDays.includes(index) ? "selected" : ""} aria-pressed={openDays.includes(index)} onClick={() => setOpenDays((current) => toggle(current, index))}>{t(day)}</button>
          ))}
        </div>
        <div className="form-pair service-hours">
          <label className="field-label">{t("From")}
            <input type="time" value={openFrom} onChange={(event) => setOpenFrom(event.target.value)} />
          </label>
          <label className="field-label">{t("To")}
            <input type="time" value={openTo} onChange={(event) => setOpenTo(event.target.value)} />
          </label>
        </div>
        <label className="field-label">{t("How long it takes, in minutes")} <span>{t("OPTIONAL")}</span>
          <input type="number" inputMode="numeric" min="5" max="1440" step="5" value={duration} onChange={(event) => setDuration(event.target.value)} placeholder="60" />
        </label>
      </fieldset>

      <fieldset>
        <legend>{t("Gifts customers can add")} <span className="optional-tag">{t("OPTIONAL")}</span></legend>
        <p className="service-hint">{t("Choose shop products that go with this service, up to {count}. Customers may add them when they book, or book the service alone. They are brought to your place.", { count: serviceLimits.products })}</p>
        {shopProducts === null ? <p className="service-hint">{t("Loading…")}</p> : <>
          {shopProducts.length > 8 && <input type="search" className="service-product-search" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder={t("Search the shop")} aria-label={t("Search the shop")} />}
          <div className="service-products" role="group" aria-label={t("Gifts customers can add")}>
            {shopProducts
              .filter((product) => productIds.includes(product.id) || !productSearch.trim() || `${product.name} ${t(product.name)} ${product.category}`.toLowerCase().includes(productSearch.trim().toLowerCase()))
              .sort((a, b) => Number(productIds.includes(b.id)) - Number(productIds.includes(a.id)))
              .map((product) => {
                const picked = productIds.includes(product.id);
                return (
                  <button type="button" key={product.id} className={picked ? "selected" : ""} aria-pressed={picked} disabled={!picked && productIds.length >= serviceLimits.products}
                    onClick={() => setProductIds((current) => toggle(current, product.id))}>
                    <ProductMedia src={product.image} alt="" loading="lazy" />
                    <span>{picked ? "✓ " : ""}{t(product.name)}</span><b>{formatPrice(product.price)}</b>
                  </button>
                );
              })}
          </div>
          <small className="service-hint">{productIds.length ? t("{count} chosen", { count: productIds.length }) : t("None chosen: customers book the service alone.")}</small>
        </>}
      </fieldset>

      <label className="service-show"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} /> {t("Show it to customers")}</label>
      <p className="service-hint">{editing ? t("Changes other than showing or hiding it are checked by Mesob first. Until then customers can't book it.") : t("Mesob checks every new service first. You get a notification when customers can book it.")}</p>

      {error && <p className="form-error form-error-banner" role="alert">{t(error)}</p>}
      <div className="service-form-actions">
        <SubmitButton busy={saving} busyLabel={t("Saving…")}>{t("Save")}</SubmitButton>
        <button type="button" className="button button-outline" onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </form>
  );
}
