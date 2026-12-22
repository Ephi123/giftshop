"use client";

import { type ChangeEvent, type FormEvent, type ReactNode, useState } from "react";
import GiftFitFields from "../admin/GiftFitFields";
import ProductPictures, { MAX_VIEWS, pictureFileTypes } from "../admin/ProductPictures";
import { uploadPicture } from "../admin/uploadPicture";
import { useTurnGif } from "../admin/useTurnGif";
import { checkGiftFit, everyone, type GiftFit } from "../lib/giftFinder";
import { tKey } from "../lib/i18n";
import { isUploadedMedia, isVideoSource } from "../lib/productMedia";
import { getProductStock, type Product, type ProductColor } from "../lib/shop";
import { asSaleUnit, countedUnits, formatQuantity, measuredUnits, priceUnitLabel, quantityStep, roundQuantity, soldByAmount, stockUnitLabels, unitExamples, unitNames, unitSteps, type SaleUnit } from "../lib/units";
import { limits, validateProduct } from "../lib/validation";
import { parcelHints, parcelNames, parcelSizes, type ParcelSize } from "../lib/shipping";
import { CharacterCount, FieldError, FieldHint, SubmitButton, useFormValidation } from "./form";
import { usePreferences } from "./Preferences";
import ProductMedia from "./ProductMedia";

// The one product form: the admin's (Admin → Products) and the shop owners' (My shop) are this
// same form, so both can post the same things. Every colour has its own pictures, which
// customers see when they choose that colour.

type Draft = {
  name: string;
  category: string;
  price: string;
  stockQuantity: string;
  /** How it is sold; the price is per one (per kg, per pair…). */
  saleUnit: SaleUnit;
  /** Step customers buy in, for kg products: "0.25", "0.5" or "1". */
  unitStep: string;
  description: string;
  image: string;
  /** Pictures from other sides. */
  views: string[];
  color: string;
  tag: string;
  /** Who it is a good gift for. */
  fit: GiftFit;
  colors: ProductColor[];
  sizes: string;
  /** Each choice's own price, typed; empty: the product's price. */
  sizePrices: Record<string, string>;
  /** Whether each choice counts its own stock (shoe sizes, S/M/L…); the product's is then their total. */
  sizeStockOn: boolean;
  sizeStock: Record<string, string>;
  parcel: ParcelSize;
};

const emptyDraft: Draft = {
  name: "", category: "", price: "", stockQuantity: "", saleUnit: "piece", unitStep: "1", description: "",
  image: "", views: [], color: "#e8e9df", tag: "", fit: everyone, colors: [], sizes: "", sizePrices: {}, sizeStockOn: false, sizeStock: {}, parcel: "small",
};

/** Colours to add with one tap. */
const commonColors: { name: string; hex: string }[] = [
  { name: tKey("Red"), hex: "#c62828" }, { name: tKey("Green"), hex: "#2e7d32" }, { name: tKey("Yellow"), hex: "#f2c230" },
  { name: tKey("Blue"), hex: "#1f5fbf" }, { name: tKey("Black"), hex: "#1b1b1b" }, { name: tKey("White"), hex: "#ffffff" },
  { name: tKey("Grey"), hex: "#8b8f8c" }, { name: tKey("Brown"), hex: "#7a4a2a" }, { name: tKey("Orange"), hex: "#ef7d1a" },
  { name: tKey("Pink"), hex: "#ec7fa9" }, { name: tKey("Purple"), hex: "#7b3fa0" }, { name: tKey("Gold"), hex: "#c9a13b" },
];

// Photos are sent together with the product; the server takes 10 MB in all.
const maxPhotoCharacters = 9_000_000;

function draftFrom(product: Product): Draft {
  return {
    name: product.name,
    category: product.category,
    price: String(product.price),
    stockQuantity: String(getProductStock(product)),
    saleUnit: asSaleUnit(product.saleUnit),
    unitStep: String(quantityStep(product)),
    description: product.description,
    image: product.image,
    views: product.gallery || [],
    color: product.color,
    tag: product.tag || "",
    fit: product.fit ?? everyone,
    colors: (product.colors || []).map((option) => ({ ...option, images: [...(option.images || [])] })),
    sizes: product.sizes?.join(", ") || "",
    sizePrices: Object.fromEntries(Object.entries(product.sizePrices || {}).map(([size, price]) => [size, String(price)])),
    sizeStockOn: Boolean(product.sizeStock && Object.keys(product.sizeStock).length),
    sizeStock: Object.fromEntries(Object.entries(product.sizeStock || {}).map(([size, stock]) => [size, String(stock)])),
    parcel: product.parcel ?? "small",
  };
}

/** Ready-made lists of choices, filled in with one tap. */
const choicePresets: { label: string; sizes: string; ownStock: boolean }[] = [
  { label: tKey("Shoes 36–45"), sizes: "36, 37, 38, 39, 40, 41, 42, 43, 44, 45", ownStock: true },
  { label: tKey("Kids' shoes 24–35"), sizes: "24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35", ownStock: true },
  { label: tKey("Clothes XS–XXL"), sizes: "XS, S, M, L, XL, XXL", ownStock: true },
  { label: tKey("Small, Medium, Large"), sizes: "Small, Medium, Large", ownStock: false },
];

const listOf = (text: string) => Array.from(new Set(text.split(",").map((item) => item.trim()).filter(Boolean)));

type Props = {
  /** The product being changed; null for a new one. */
  editing: Product | null;
  /** A shop owner's one kind of product; left out, the category is typed. */
  fixedCategory?: string;
  /** Categories to suggest. */
  categories?: string[];
  /** Whether pictures may be links to other websites (a link can show something else later). */
  links: boolean;
  priceHint?: (price: number) => string;
  stockHint?: string;
  saveLabel: string;
  /** Shown above the save button. */
  children?: ReactNode;
  /** Saves the product; throws an Error that says what is wrong. */
  onSave: (product: Product) => Promise<void>;
  onCancel?: () => void;
};

export default function ProductForm({ editing, fixedCategory, categories = [], links, priceHint, stockHint, saveLabel, children, onSave, onCancel }: Props) {
  const { t } = usePreferences();
  const [draft, setDraft] = useState<Draft>(() => ({
    ...(editing ? draftFrom(editing) : emptyDraft),
    ...(fixedCategory ? { category: fixedCategory } : {}),
  }));
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Sizes or other choices: only for products that have them (shoes, clothes, cakes in two sizes…).
  const [showChoices, setShowChoices] = useState(() => Boolean(editing?.sizes?.length));
  const turnGif = useTurnGif(
    [draft.image, ...draft.views],
    editing ? { pictures: [editing.image, ...(editing.gallery || [])], animation: editing.animation } : null,
  );
  const byKg = soldByAmount({ saleUnit: draft.saleUnit });
  const perUnit = priceUnitLabel({ saleUnit: draft.saleUnit });
  // With stock for each choice, the product's stock is their total.
  const choiceList = listOf(draft.sizes);
  const countsBySize = draft.sizeStockOn && choiceList.length > 0;
  const stockText = countsBySize
    ? String(roundQuantity(choiceList.reduce((sum, size) => sum + (Number(draft.sizeStock[size]) || 0), 0)))
    : draft.stockQuantity;
  const busy = uploading || saving;
  const set = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));

  const form = useFormValidation(
    {
      name: draft.name,
      category: draft.category,
      price: draft.price,
      stockQuantity: stockText,
      saleUnit: draft.saleUnit,
      description: draft.description,
      image: draft.image,
      galleryUrls: draft.views.filter((image) => !isUploadedMedia(image)),
      // Photos themselves are long; their kind is enough to check.
      colors: draft.colors.map((option) => ({ name: option.name, hex: option.hex, images: (option.images || []).map((image) => (image.startsWith("data:") ? "data:image/jpeg;base64,x" : image)) })),
      sizes: listOf(draft.sizes),
      tag: draft.tag,
    },
    validateProduct,
  );

  async function addFiles(files: File[], target: "main" | "view" | number) {
    setError("");
    if (target === "view" && draft.views.length + files.length > MAX_VIEWS) {
      return setError(t("You can add up to {count} pictures from other sides.", { count: MAX_VIEWS }));
    }
    if (typeof target === "number" && (draft.colors[target].images || []).length + files.length > limits.productColorImagesMax) {
      return setError(t("Add up to {count} pictures for one colour.", { count: limits.productColorImagesMax }));
    }
    setUploading(true);
    try {
      const pictures: string[] = [];
      for (const file of files) pictures.push(await uploadPicture(file));
      setDraft((current) => {
        if (target === "main") return { ...current, image: pictures[0] };
        if (target === "view") return { ...current, views: Array.from(new Set([...current.views, ...pictures])).filter((picture) => picture !== current.image) };
        return {
          ...current,
          // No main picture yet: the first colour's picture is it, until another is chosen.
          image: current.image || pictures[0],
          colors: current.colors.map((option, index) => (index === target ? { ...option, images: Array.from(new Set([...(option.images || []), ...pictures])) } : option)),
        };
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The selected files couldn't be prepared.");
    } finally {
      setUploading(false);
    }
  }

  const changeColor = (index: number, changes: Partial<ProductColor>) => setDraft((current) => ({
    ...current, colors: current.colors.map((option, at) => (at === index ? { ...option, ...changes } : option)),
  }));
  const addColor = (color: { name: string; hex: string }) => setDraft((current) => ({ ...current, colors: [...current.colors, { ...color, images: [] }] }));
  const usedColors = new Set(draft.colors.map((option) => option.name.trim().toLowerCase()));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!form.check(event)) return setError("Please fix the highlighted product details.");
    if (!draft.image) return setError("Add a main picture for the product.");
    const checkedFit = checkGiftFit(draft.fit);
    if ("error" in checkedFit) return setError(checkedFit.error);
    const gallery = draft.views.filter((image) => image !== draft.image);
    const colors = draft.colors.map((option) => ({ name: option.name.trim(), hex: option.hex, images: option.images || [] }));
    const photos = [draft.image, ...gallery, ...colors.flatMap((option) => option.images)].filter((image) => image.startsWith("data:"));
    if (photos.reduce((total, photo) => total + photo.length, 0) > maxPhotoCharacters) {
      return setError("These photos are too large together. Remove some, or save now and add the rest with Edit.");
    }
    const sizes = listOf(draft.sizes);
    // A choice's own price: a positive amount, to the cent; left empty, it costs the product's price.
    const sizePrices: Record<string, number> = {};
    for (const size of sizes) {
      const text = (draft.sizePrices[size] ?? "").trim();
      if (!text) continue;
      const amount = Number(text);
      if (!(amount > 0) || !/^\d+(\.\d{1,2})?$/.test(text)) return setError(t("Enter a price above 0 for {size}, or leave it empty.", { size }));
      sizePrices[size] = amount;
    }
    // Each choice's own stock: needed for every choice once it is turned on.
    const sizeStock: Record<string, number> = {};
    if (countsBySize) {
      for (const size of sizes) {
        const text = (draft.sizeStock[size] ?? "").trim();
        const amount = Number(text);
        if (!text || !Number.isFinite(amount) || amount < 0 || (byKg ? !/^\d+(\.\d{1,3})?$/.test(text) : !Number.isInteger(amount))) {
          return setError(t("Enter how many of {size} are in stock (0 or more).", { size }));
        }
        sizeStock[size] = byKg ? roundQuantity(amount) : amount;
      }
    }
    setSaving(true);
    try {
      const animation = await turnGif.save();
      await onSave({
        id: editing?.id || crypto.randomUUID(),
        createdAt: editing?.createdAt || new Date(0).toISOString(),
        name: draft.name.trim(),
        category: draft.category.trim(),
        price: Number(draft.price),
        stockQuantity: byKg ? roundQuantity(Number(stockText)) : Number(stockText),
        ...(draft.saleUnit !== "piece" ? { saleUnit: draft.saleUnit, ...(byKg ? { unitStep: Number(draft.unitStep) } : {}) } : {}),
        description: draft.description.trim(),
        image: draft.image,
        color: draft.color,
        ...(draft.tag.trim() ? { tag: draft.tag.trim() } : {}),
        fit: checkedFit.fit,
        ...(draft.parcel !== "small" ? { parcel: draft.parcel } : {}),
        ...(gallery.length ? { gallery } : {}),
        ...(colors.length ? { colors } : {}),
        ...(sizes.length ? { sizes } : {}),
        ...(Object.keys(sizePrices).length ? { sizePrices } : {}),
        ...(countsBySize ? { sizeStock } : {}),
        ...(animation ? { animation } : {}),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The product could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="product-editor" id="product-editor" onSubmit={(event) => void save(event)} noValidate>
      <p className="eyebrow">{editing ? t("Edit the details") : t("Add something lovely")}</p>
      <h2>{editing ? t("Change {name}", { name: editing.name }) : t("New product")}</h2>
      <label className="field-label">{t("Product name")}
        <input value={draft.name} onChange={(event) => set({ name: event.target.value })} maxLength={limits.productName.max} {...form.field("name", "product")} />
        <FieldError idPrefix="product" name="name" message={form.errors.name} />
      </label>
      <div className="form-pair">
        <label className="field-label">{t("Category")}
          {fixedCategory
            ? <input value={t(fixedCategory)} readOnly />
            : <input value={draft.category} onChange={(event) => set({ category: event.target.value })} list="product-categories" maxLength={limits.productCategory.max} {...form.field("category", "product")} />}
          <FieldError idPrefix="product" name="category" message={form.errors.category} />
          {!fixedCategory && <datalist id="product-categories">{categories.map((category) => <option value={category} key={category} />)}</datalist>}
        </label>
        <label className="field-label">{perUnit ? t("Price {per} (ETB, birr)", { per: t(perUnit) }) : t("Price (ETB, birr)")}
          <input type="number" inputMode="decimal" min="0.01" step="0.01" value={draft.price} onChange={(event) => set({ price: event.target.value })} {...form.field("price", "product")} />
          <FieldError idPrefix="product" name="price" message={form.errors.price} />
          {priceHint && <FieldHint>{priceHint(Number(draft.price))}</FieldHint>}
        </label>
      </div>
      <fieldset className="sold-by-field">
        <legend>{t("Sold by")}</legend>
        <label className="field-label sold-by-unit">
          <span className="visually-hidden">{t("Sold by")}</span>
          <select value={draft.saleUnit} onChange={(event) => {
            const saleUnit = asSaleUnit(event.target.value);
            const steps = soldByAmount({ saleUnit }) ? unitSteps[saleUnit as keyof typeof unitSteps] : [1];
            set({ saleUnit, unitStep: String(steps.includes(Number(draft.unitStep)) ? Number(draft.unitStep) : steps[steps.length - 1]) });
          }}>
            <optgroup label={t("Counted")}>
              {countedUnits.map((unit) => <option key={unit} value={unit}>{t(unitNames[unit])}</option>)}
            </optgroup>
            <optgroup label={t("Measured")}>
              {measuredUnits.map((unit) => <option key={unit} value={unit}>{t(unitNames[unit])}</option>)}
            </optgroup>
          </select>
          <FieldHint>{t("For example: {examples}", { examples: t(unitExamples[draft.saleUnit]) })}</FieldHint>
        </label>
        {byKg && (
          <label className="field-label">{t("Customers buy in steps of")}
            <select value={draft.unitStep} onChange={(event) => set({ unitStep: event.target.value })}>
              {unitSteps[draft.saleUnit as keyof typeof unitSteps].map((step) => <option key={step} value={String(step)}>{formatQuantity(step, draft.saleUnit)}</option>)}
            </select>
            <FieldHint>{t("The price above is {per}. A customer buying {amount} pays {times} × that price.", { per: t(perUnit), amount: formatQuantity(2.5, draft.saleUnit), times: "2.5" })}</FieldHint>
          </label>
        )}
      </fieldset>
      <label className="field-label">{draft.saleUnit === "piece" ? t("Quantity in stock") : t("In stock ({unit})", { unit: t(stockUnitLabels[draft.saleUnit]) })}
        <input type="number" inputMode={byKg ? "decimal" : "numeric"} min="0" step={byKg ? "0.001" : "1"} value={stockText} readOnly={countsBySize} onChange={(event) => set({ stockQuantity: event.target.value })} {...form.field("stockQuantity", "product")} />
        <FieldError idPrefix="product" name="stockQuantity" message={form.errors.stockQuantity} />
        {countsBySize && <FieldHint>{t("The total of each choice's stock below.")}</FieldHint>}
        {stockHint && <FieldHint>{stockHint}</FieldHint>}
      </label>
      <label className="field-label">{t("Description")}
        <textarea value={draft.description} onChange={(event) => set({ description: event.target.value })} rows={3} maxLength={limits.productDescription.max} {...form.field("description", "product")} />
        <CharacterCount value={draft.description} max={limits.productDescription.max} />
        <FieldError idPrefix="product" name="description" message={form.errors.description} />
      </label>

      <ProductPictures
        main={draft.image}
        views={draft.views}
        busy={busy}
        links={links}
        turnGif={turnGif}
        onChange={({ main, views }) => set({ image: main, views })}
        onFiles={(files, slot) => void addFiles(files, slot)}
      />
      <FieldError idPrefix="product" name="image" message={form.errors.image || form.errors.gallery} />

      <fieldset className="product-colors" disabled={busy}>
        <legend>{t("Colours")}</legend>
        <FieldHint>{t("Does it come in more than one colour? Tap each colour, then add pictures of the product in that colour. Customers see them when they choose it.")}</FieldHint>
        <div className="product-color-palette">
          {commonColors.filter((color) => !usedColors.has(color.name.toLowerCase())).map((color) => (
            <button type="button" key={color.name} disabled={draft.colors.length >= limits.productColorsMax} onClick={() => addColor(color)}>
              <i style={{ backgroundColor: color.hex }} aria-hidden="true" />{t(color.name)}
            </button>
          ))}
          <button type="button" disabled={draft.colors.length >= limits.productColorsMax} onClick={() => addColor({ name: "", hex: "#59724f" })}>+ {t("Another colour")}</button>
        </div>
        {draft.colors.map((option, index) => (
          <ColorCard
            key={index}
            color={option}
            number={index + 1}
            needsPicture={form.submitted && !(option.images || []).length}
            onChange={(changes) => changeColor(index, changes)}
            onRemove={() => setDraft((current) => ({ ...current, colors: current.colors.filter((_, at) => at !== index) }))}
            onFiles={(files) => void addFiles(files, index)}
          />
        ))}
        <FieldError idPrefix="product" name="colors" message={form.errors.colors} />
      </fieldset>

      {showChoices ? (
        <div className="choices-section">
          <label className="field-label">{t("Choices: sizes or amounts")} <span>{t("With commas between them")}</span>
            <input value={draft.sizes} onChange={(event) => set({ sizes: event.target.value })} placeholder={t("e.g. Small, Big or 1 L, 2 L")} {...form.field("sizes", "product")} />
            <FieldError idPrefix="product" name="sizes" message={form.errors.sizes} />
          </label>
          <div className="choice-presets" aria-label={t("Ready-made lists")}>
            {choicePresets.map((preset) => (
              <button type="button" key={preset.label} className="choice-preset" onClick={() => set({ sizes: preset.sizes, sizeStockOn: preset.ownStock || draft.sizeStockOn })}>{t(preset.label)}</button>
            ))}
          </div>
          {choiceList.length > 0 && (
            <fieldset className={`choice-prices${countsBySize ? " with-stock" : ""}`}>
              <legend>{countsBySize ? t("Price and stock of each choice") : t("Price of each choice")}</legend>
              <p className="field-hint">{t("Give a choice its own price, or leave it empty to use the product's price ({price}).", { price: draft.price ? `${draft.price} ETB` : "—" })}</p>
              <label className="choice-stock-toggle">
                <input type="checkbox" checked={draft.sizeStockOn} onChange={(event) => set({ sizeStockOn: event.target.checked })} />
                {t("Count stock for each choice (e.g. how many pairs of size 41)")}
              </label>
              {choiceList.map((size) => (
                <div key={size} className="choice-row">
                  <b>{size}</b>
                  <label className="field-label"><span>{t("Price")}</span>
                    <input type="number" inputMode="decimal" min="0.01" step="0.01" value={draft.sizePrices[size] ?? ""} placeholder={draft.price}
                      onChange={(event) => set({ sizePrices: { ...draft.sizePrices, [size]: event.target.value } })} />
                  </label>
                  {countsBySize && (
                    <label className="field-label"><span>{t("In stock")}</span>
                      <input type="number" inputMode={byKg ? "decimal" : "numeric"} min="0" step={byKg ? "0.001" : "1"} value={draft.sizeStock[size] ?? ""} placeholder="0"
                        onChange={(event) => set({ sizeStock: { ...draft.sizeStock, [size]: event.target.value } })} />
                    </label>
                  )}
                </div>
              ))}
            </fieldset>
          )}
          <button type="button" className="text-button choices-remove" onClick={() => { setShowChoices(false); set({ sizes: "", sizePrices: {}, sizeStock: {}, sizeStockOn: false }); }}>{t("Remove the choices")}</button>
        </div>
      ) : (
        <button type="button" className="choice-preset choices-add" onClick={() => setShowChoices(true)}>+ {t("Add sizes or choices")}</button>
      )}
      <div className="form-pair">
        <label className="field-label">{t("Colour behind the picture")}
          <input type="color" value={draft.color} onChange={(event) => set({ color: event.target.value })} />
        </label>
        <label className="field-label">{t("Product label (optional)")}
          <input value={draft.tag} onChange={(event) => set({ tag: event.target.value })} placeholder={t("e.g. New")} maxLength={limits.productTag.max} {...form.field("tag", "product")} />
          <FieldError idPrefix="product" name="tag" message={form.errors.tag} />
        </label>
      </div>
      <GiftFitFields fit={draft.fit} onChange={(fit) => set({ fit })} />
      <fieldset className="parcel-choice">
        <legend>{t("Size for delivery")}</legend>
        <p className="field-hint">{t("Bigger things cost more to deliver. Choose the size of the wrapped gift.")}</p>
        {parcelSizes.map((parcel) => (
          <label key={parcel} className={draft.parcel === parcel ? "chosen" : ""}>
            <input type="radio" name="parcel" value={parcel} checked={draft.parcel === parcel} onChange={() => set({ parcel })} />
            <b>{t(parcelNames[parcel])}</b>
            <small>{t(parcelHints[parcel])}</small>
          </label>
        ))}
      </fieldset>
      {children}
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <SubmitButton busy={busy} busyLabel={uploading ? t("Uploading…") : t("Saving…")} arrow="↗">{saveLabel}</SubmitButton>
      {onCancel && <button type="button" className="text-button cancel-edit" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>}
    </form>
  );
}

/** One colour of the product: its name, its swatch and its own pictures. */
function ColorCard({ color, number, needsPicture, onChange, onRemove, onFiles }: {
  color: ProductColor;
  number: number;
  needsPicture: boolean;
  onChange: (changes: Partial<ProductColor>) => void;
  onRemove: () => void;
  onFiles: (files: File[]) => void;
}) {
  const { t } = usePreferences();
  const images = color.images || [];
  const name = color.name.trim() ? t(color.name.trim()) : t("Colour {number}", { number });

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (files.length) onFiles(files);
  }

  return (
    <section className={`product-color-card${needsPicture ? " needs-picture" : ""}`} aria-label={name}>
      <div className="product-color-fields">
        <label className="product-color-swatch" title={t("Change the colour")}>
          <input type="color" value={color.hex} onChange={(event) => onChange({ hex: event.target.value })} aria-label={t("Change the colour")} />
        </label>
        <input value={color.name} maxLength={limits.productColorName.max} onChange={(event) => onChange({ name: event.target.value })} placeholder={t("Colour name, e.g. Forest green")} aria-label={t("Colour name")} aria-invalid={needsPicture || undefined} />
        <button type="button" className="text-button" onClick={onRemove}>{t("Remove")}</button>
      </div>
      <div className="product-color-pictures">
        {images.map((image, index) => (
          <div className="product-picture" key={index}>
            <ProductMedia src={image} alt={`${name} ${index + 1}`} video={isVideoSource(image) ? "loop" : undefined} />
            <span className="product-picture-actions">
              {index > 0 && (
                <button type="button" onClick={() => onChange({ images: [image, ...images.filter((_, at) => at !== index)] })} aria-label={t("Show picture {number} first", { number: index + 1 })}>{t("First")}</button>
              )}
              <button type="button" onClick={() => onChange({ images: images.filter((_, at) => at !== index) })} aria-label={t("Remove picture {number}", { number: index + 1 })}>×</button>
            </span>
          </div>
        ))}
        {images.length < limits.productColorImagesMax && (
          <label className="product-picture product-picture-add"><i aria-hidden="true">+</i><b>{t("Pictures of {colour}", { colour: name })}</b>
            <input type="file" accept={pictureFileTypes} multiple onChange={pick} />
          </label>
        )}
      </div>
    </section>
  );
}
