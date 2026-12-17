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
import { quantityStep, roundQuantity, soldByKg } from "../lib/units";
import { limits, validateProduct } from "../lib/validation";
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
  /** "kg": price is per kg and stock is in kg. */
  saleUnit: "piece" | "kg";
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
};

const emptyDraft: Draft = {
  name: "", category: "", price: "", stockQuantity: "", saleUnit: "piece", unitStep: "1", description: "",
  image: "", views: [], color: "#e8e9df", tag: "", fit: everyone, colors: [], sizes: "",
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
    saleUnit: soldByKg(product) ? "kg" : "piece",
    unitStep: String(quantityStep(product)),
    description: product.description,
    image: product.image,
    views: product.gallery || [],
    color: product.color,
    tag: product.tag || "",
    fit: product.fit ?? everyone,
    colors: (product.colors || []).map((option) => ({ ...option, images: [...(option.images || [])] })),
    sizes: product.sizes?.join(", ") || "",
  };
}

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
  const turnGif = useTurnGif(
    [draft.image, ...draft.views],
    editing ? { pictures: [editing.image, ...(editing.gallery || [])], animation: editing.animation } : null,
  );
  const byKg = draft.saleUnit === "kg";
  const busy = uploading || saving;
  const set = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));

  const form = useFormValidation(
    {
      name: draft.name,
      category: draft.category,
      price: draft.price,
      stockQuantity: draft.stockQuantity,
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
    setSaving(true);
    try {
      const animation = await turnGif.save();
      await onSave({
        id: editing?.id || crypto.randomUUID(),
        createdAt: editing?.createdAt || new Date(0).toISOString(),
        name: draft.name.trim(),
        category: draft.category.trim(),
        price: Number(draft.price),
        stockQuantity: byKg ? roundQuantity(Number(draft.stockQuantity)) : Number(draft.stockQuantity),
        ...(byKg ? { saleUnit: "kg" as const, unitStep: Number(draft.unitStep) } : {}),
        description: draft.description.trim(),
        image: draft.image,
        color: draft.color,
        ...(draft.tag.trim() ? { tag: draft.tag.trim() } : {}),
        fit: checkedFit.fit,
        ...(gallery.length ? { gallery } : {}),
        ...(colors.length ? { colors } : {}),
        ...(sizes.length ? { sizes } : {}),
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
        <label className="field-label">{byKg ? t("Price per kg (ETB, birr)") : t("Price (ETB, birr)")}
          <input type="number" inputMode="decimal" min="0.01" step="0.01" value={draft.price} onChange={(event) => set({ price: event.target.value })} {...form.field("price", "product")} />
          <FieldError idPrefix="product" name="price" message={form.errors.price} />
          {priceHint && <FieldHint>{priceHint(Number(draft.price))}</FieldHint>}
        </label>
      </div>
      <fieldset className="sold-by-field">
        <legend>{t("Sold by")}</legend>
        <div className="sold-by-options">
          <label><input type="radio" name="sale-unit" checked={!byKg} onChange={() => set({ saleUnit: "piece", unitStep: "1" })} /> {t("The piece")}</label>
          <label><input type="radio" name="sale-unit" checked={byKg} onChange={() => set({ saleUnit: "kg" })} /> {t("The kilogram")} <small>{t("(tef, shiro, berbere…)")}</small></label>
        </div>
        {byKg && (
          <label className="field-label">{t("Customers buy in steps of")}
            <select value={draft.unitStep} onChange={(event) => set({ unitStep: event.target.value })}>
              <option value="0.25">250 g (0.25 kg)</option>
              <option value="0.5">500 g (0.5 kg)</option>
              <option value="1">1 kg</option>
            </select>
            <FieldHint>{t("The price above is per kg. A customer buying 2.5 kg pays 2.5 × that price.")}</FieldHint>
          </label>
        )}
      </fieldset>
      <label className="field-label">{byKg ? t("Kilograms in stock") : t("Quantity in stock")}
        <input type="number" inputMode={byKg ? "decimal" : "numeric"} min="0" step={byKg ? "0.001" : "1"} value={draft.stockQuantity} onChange={(event) => set({ stockQuantity: event.target.value })} {...form.field("stockQuantity", "product")} />
        <FieldError idPrefix="product" name="stockQuantity" message={form.errors.stockQuantity} />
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

      <label className="field-label">{t("Sizes")} <span>{t("With commas between them")}</span>
        <input value={draft.sizes} onChange={(event) => set({ sizes: event.target.value })} placeholder={t("Small, Medium, Large")} {...form.field("sizes", "product")} />
        <FieldError idPrefix="product" name="sizes" message={form.errors.sizes} />
      </label>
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
