"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useSession } from "next-auth/react";
import {
  getProductStock,
  sortProductsByNewest,
} from "../lib/shop";
import type { OrderStatus, Product, ProductColor, ShopOrder } from "../lib/shop";

type ProductDraft = {
  name: string;
  category: string;
  price: string;
  stockQuantity: string;
  description: string;
  image: string;
  color: string;
  tag: string;
  gallery: string;
  galleryUploads: string[];
  colors: ProductColor[];
  sizes: string;
};

type OrderDraft = {
  status: Exclude<OrderStatus, "Delivered">;
  trackingNumber: string;
  driverId: string;
};

type DeliveryPerson = { id: string; name: string; phone: string; active: boolean };
type AdminNotification = { id: string; orderId: string; message: string; createdAt: string; readAt: string | null };
const emptyDraft: ProductDraft = {
  name: "",
  category: "",
  price: "",
  stockQuantity: "",
  description: "",
  image: "",
  color: "#e8e9df",
  tag: "",
  gallery: "",
  galleryUploads: [],
  colors: [],
  sizes: "",
};

const maxSourceImageBytes = 15 * 1024 * 1024;
const maxUploadedImageCharacters = 500_000;
const maxProductImageCharacters = 2_000_000;
const statuses: Exclude<OrderStatus, "Delivered">[] = ["Placed", "Processing", "Shipped"];

function draftFromProduct(product: Product): ProductDraft {
  return {
    name: product.name,
    category: product.category,
    price: String(product.price),
    stockQuantity: String(getProductStock(product)),
    description: product.description,
    image: product.image,
    color: product.color,
    tag: product.tag || "",
    gallery: product.gallery?.filter((image) => !image.startsWith("data:image/")).join("\n") || "",
    galleryUploads: product.gallery?.filter((image) => image.startsWith("data:image/")) || [],
    colors: product.colors?.map((option) => ({
      ...option,
      ...(option.images ? { images: [...option.images] } : {}),
    })) || [],
    sizes: product.sizes?.join(", ") || "",
  };
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function isImageSource(value: string) {
  return isHttpUrl(value) || /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value);
}

async function compressImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error(`${file.name} is not an image.`);
  }
  if (file.size > maxSourceImageBytes) {
    throw new Error(`${file.name} is larger than 15 MB.`);
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser doesn't support local image uploads.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser couldn't prepare the selected image.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let image = canvas.toDataURL("image/jpeg", 0.78);
    if (image.length > maxUploadedImageCharacters) {
      image = canvas.toDataURL("image/jpeg", 0.58);
    }
    if (image.length > maxUploadedImageCharacters) {
      throw new Error(`${file.name} is too detailed to store in this browser. Choose a smaller image.`);
    }
    return image;
  } finally {
    bitmap.close();
  }
}

export default function AdminPage() {
  const { data: session, status: authStatus } = useSession();
  const googleOAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true";
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [deliveryPeople, setDeliveryPeople] = useState<DeliveryPerson[]>([]);
  const [siteOrigin, setSiteOrigin] = useState("");
  const [orderDrafts, setOrderDrafts] = useState<Record<string, OrderDraft>>({});
  const [activeTab, setActiveTab] = useState<"products" | "orders" | "delivery">("orders");
  const [printingOrderId, setPrintingOrderId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);

  useEffect(() => {
    setSiteOrigin(window.location.origin);
    if (authStatus !== "authenticated" || !session?.user?.roles.includes("admin")) return;
    void fetch("/api/products?admin=1")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) {
          throw new Error(
            typeof result === "object" && result !== null && "error" in result &&
              typeof result.error === "string"
              ? result.error
              : "The product catalog could not be loaded.",
          );
        }
        if (!Array.isArray(result)) throw new Error("The product catalog response was invalid.");
        setProducts(result as Product[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "The product catalog could not be loaded.");
      });
    void fetch("/api/orders")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Orders could not be loaded.");
        if (!Array.isArray(result)) throw new Error("The orders response was invalid.");
        setOrders(result as ShopOrder[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Orders could not be loaded.");
      });
    void fetch("/api/delivery/people")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Delivery people could not be loaded.");
        if (!Array.isArray(result)) throw new Error("The delivery people response was invalid.");
        setDeliveryPeople(result as DeliveryPerson[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Delivery people could not be loaded.");
      });
    void fetch("/api/notifications")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Admin notifications could not be loaded.");
        if (!Array.isArray(result)) throw new Error("The notifications response was invalid.");
        setNotifications(result as AdminNotification[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Admin notifications could not be loaded.");
      });
  }, [authStatus, session]);

  function startNewProduct() {
    setEditingId("");
    setDraft(emptyDraft);
    setError("");
    setActiveTab("products");
    document.querySelector("#product-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function editProduct(product: Product) {
    setEditingId(product.id);
    setDraft(draftFromProduct(product));
    setError("");
    document.querySelector("#product-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function handleImageUpload(
    event: ChangeEvent<HTMLInputElement>,
    target: { type: "gallery" } | { type: "color"; index: number },
  ) {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (files.length === 0) return;
    if (files.length > 8) {
      setError("Upload up to 8 images at a time.");
      return;
    }
    void addImageFiles(files, target);
  }

  async function addImageFiles(
    files: File[],
    target: { type: "gallery" } | { type: "color"; index: number },
  ) {
    setUploadingImages(true);
    setError("");
    try {
      const images: string[] = [];
      for (const file of files) images.push(await compressImage(file));
      setDraft((current) => {
        if (target.type === "gallery") {
          return { ...current, galleryUploads: [...current.galleryUploads, ...images] };
        }
        return {
          ...current,
          colors: current.colors.map((option, index) =>
            index === target.index
              ? { ...option, images: [...(option.images || []), ...images] }
              : option,
          ),
        };
      });
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "The selected images couldn't be prepared.",
      );
    } finally {
      setUploadingImages(false);
    }
  }

  function updateColor(index: number, changes: Partial<ProductColor>) {
    setDraft((current) => ({
      ...current,
      colors: current.colors.map((option, optionIndex) =>
        optionIndex === index ? { ...option, ...changes } : option,
      ),
    }));
  }

  function removeColorImage(colorIndex: number, imageIndex: number) {
    setDraft((current) => ({
      ...current,
      colors: current.colors.map((option, optionIndex) =>
        optionIndex === colorIndex
          ? { ...option, images: (option.images || []).filter((_, index) => index !== imageIndex) }
          : option,
      ),
    }));
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const price = Number(draft.price);
    const stockQuantity = Number(draft.stockQuantity);
    if (!draft.name.trim() || !draft.category.trim() || !draft.description.trim()) {
      setError("Enter a product name, category, and description.");
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setError("Enter a product price greater than zero.");
      return;
    }
    if (
      draft.stockQuantity.trim() === "" ||
      !Number.isInteger(stockQuantity) ||
      stockQuantity < 0
    ) {
      setError("Enter a whole-number stock quantity of zero or more.");
      return;
    }
    const colorsWithImages: ProductColor[] = [];
    const colorNames = new Set<string>();
    for (const option of draft.colors) {
      const name = option.name.trim();
      const normalizedName = name.toLowerCase();
      if (!name || !/^#[0-9a-f]{6}$/i.test(option.hex) || colorNames.has(normalizedName)) {
        setError("Give each color a unique name and choose its color swatch.");
        return;
      }
      colorNames.add(normalizedName);
      const images = (option.images || []).map((image) => image.trim()).filter(Boolean);
      if (images.some((image) => !isImageSource(image))) {
        setError(`Each ${name} image must be an http or https URL or an uploaded photo.`);
        return;
      }
      colorsWithImages.push(images.length ? { name, hex: option.hex, images } : { name, hex: option.hex });
    }
    const galleryUrls = draft.gallery.split(/\r?\n/).map((image) => image.trim()).filter(Boolean);
    if (galleryUrls.some((image) => !isHttpUrl(image))) {
      setError("Each gallery URL must be a complete http or https URL.");
      return;
    }
    const gallery = [...galleryUrls, ...draft.galleryUploads];
    const inlineImages = [
      ...draft.galleryUploads,
      ...colorsWithImages.flatMap((option) => option.images || []),
    ].filter((image) => image.startsWith("data:image/"));
    if (inlineImages.reduce((total, image) => total + image.length, 0) > maxProductImageCharacters) {
      setError("These uploaded photos exceed this browser's per-product storage limit. Remove some or use smaller images.");
      return;
    }
    const sizes = Array.from(new Set(draft.sizes.split(",").map((size) => size.trim()).filter(Boolean)));
    const product: Product = {
      id: editingId || crypto.randomUUID(),
      createdAt:
        products.find((current) => current.id === editingId)?.createdAt ||
        new Date(0).toISOString(),
      name: draft.name.trim(),
      category: draft.category.trim(),
      price,
      stockQuantity,
      description: draft.description.trim(),
      image:
        draft.image.trim() ||
        "https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=800&q=85",
      color: draft.color,
      ...(draft.tag.trim() ? { tag: draft.tag.trim() } : {}),
      ...(gallery.length ? { gallery } : {}),
      ...(colorsWithImages.length ? { colors: colorsWithImages } : {}),
      ...(sizes.length ? { sizes } : {}),
    };
    try {
      const response = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(product),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "The product could not be saved.";
        throw new Error(message);
      }
      const catalogResponse = await fetch("/api/products?admin=1");
      if (!catalogResponse.ok) throw new Error("Product saved, but the catalog could not be refreshed.");
      const catalog: unknown = await catalogResponse.json();
      if (!Array.isArray(catalog)) throw new Error("The refreshed product catalog response was invalid.");
      setProducts(catalog as Product[]);
      setEditingId("");
      setDraft(emptyDraft);
      setError("");
      setNotice(editingId ? "Product updated." : "Product added to the catalog.");
      window.setTimeout(() => setNotice(""), 2600);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The product couldn't be saved.");
    }
  }

  function deleteProduct(product: Product) {
    if (!window.confirm(`Remove "${product.name}" from the catalog?`)) return;
    void fetch(`/api/products?id=${encodeURIComponent(product.id)}`, { method: "DELETE" })
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string"
              ? result.error
              : "The product could not be removed.";
          throw new Error(message);
        }
        setProducts((current) => current.filter((item) => item.id !== product.id));
      if (editingId === product.id) {
        setEditingId("");
        setDraft(emptyDraft);
      }
      setNotice("Product removed from the catalog.");
      window.setTimeout(() => setNotice(""), 2600);
      })
      .catch((deleteError: unknown) => {
        setError(deleteError instanceof Error ? deleteError.message : "The product couldn't be removed.");
      });
  }

  function getOrderDraft(order: ShopOrder): OrderDraft {
    return orderDrafts[order.id] || {
      status: order.status === "Delivered" ? "Shipped" : order.status,
      trackingNumber: order.trackingNumber,
      driverId: order.deliveryPersonId || "",
    };
  }

  async function saveOrder(order: ShopOrder) {
    const changes = getOrderDraft(order);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: changes.status,
          trackingNumber: changes.trackingNumber.trim(),
          deliveryPersonId: changes.driverId || null,
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "The delivery update could not be saved.";
        throw new Error(message);
      }

      const refreshed = await fetch("/api/orders");
      if (!refreshed.ok) throw new Error("Delivery details saved, but orders could not be refreshed.");
      const nextOrders: unknown = await refreshed.json();
      if (!Array.isArray(nextOrders)) throw new Error("The updated orders response was invalid.");
      setOrders(nextOrders as ShopOrder[]);
      setNotice(`${order.orderNumber} delivery details updated.`);
      window.setTimeout(() => setNotice(""), 2600);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The delivery update could not be saved.");
    }
  }

  async function setDeliveryApproval(person: DeliveryPerson, active: boolean) {
    try {
      const response = await fetch("/api/delivery/people", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: person.id, active }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "Delivery approval could not be saved.";
        throw new Error(message);
      }
      setDeliveryPeople((current) => current.map((item) =>
        item.id === person.id ? { ...item, active } : item,
      ));
      setNotice(`${person.name} ${active ? "approved" : "deactivated"} for delivery.`);
    } catch (approvalError) {
      setError(approvalError instanceof Error ? approvalError.message : "Delivery approval could not be saved.");
    }
  }

  async function markAdminNotificationRead(notification: AdminNotification) {
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: notification.id }),
      });
      if (!response.ok) throw new Error("This notification could not be marked as read.");
      setNotifications((current) => current.map((item) =>
        item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item,
      ));
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : "This notification could not be marked as read.");
    }
  }

  if (authStatus === "loading") {
    return <main className="portal-shell"><p className="eyebrow">Checking admin access…</p></main>;
  }
  if (!session?.user?.roles.includes("admin")) {
    return (
      <main className="portal-shell">
        <header className="portal-header">
          <a className="wordmark" href="/"><span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span></a>
          <nav className="portal-nav"><a href="/">Shop</a><a href="/account">Customer account</a></nav>
        </header>
        <section className="orders-empty">
          <h1>{googleOAuthEnabled ? "Admin sign-in required." : "Admin access isn’t configured yet."}</h1>
          <p>{googleOAuthEnabled
            ? "Sign in with an authorized Google account to manage the catalog."
            : "Configure Google OAuth and add your Google email to MESBO_ADMIN_EMAILS in .env.local, then restart the app."}</p>
          {googleOAuthEnabled && <a className="button button-dark" href="/account">Go to account <span>↗</span></a>}
        </section>
      </main>
    );
  }

  return (
    <main className="portal-shell admin-shell">
      <header className="portal-header">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <nav className="portal-nav">
          <a href="/">Shop</a>
          <a href="/account">Customer account</a>
        </nav>
      </header>
      <section className="portal-hero admin-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> Shop management</p>
        <h1>Good things,<br /><em>behind the scenes.</em></h1>
        <p>Manage the product catalog, orders, stock, and delivery assignments.</p>
        <div className="admin-demo-warning"><b>Authorized admin</b> — access is restricted to Google accounts listed in <code>MESBO_ADMIN_EMAILS</code>.</div>
      </section>

      <section className="admin-workspace">
        <div className="admin-toolbar">
          <div className="admin-tabs" role="tablist" aria-label="Admin sections">
            <button type="button" className={activeTab === "orders" ? "selected" : ""} onClick={() => setActiveTab("orders")} role="tab" aria-selected={activeTab === "orders"}>Orders <span>{orders.length}</span></button>
            <button type="button" className={activeTab === "products" ? "selected" : ""} onClick={() => setActiveTab("products")} role="tab" aria-selected={activeTab === "products"}>Products <span>{products.length}</span></button>
            <button type="button" className={activeTab === "delivery" ? "selected" : ""} onClick={() => setActiveTab("delivery")} role="tab" aria-selected={activeTab === "delivery"}>Delivery people <span>{deliveryPeople.filter((person) => !person.active).length}</span></button>
          </div>
          {activeTab === "products" && <button type="button" className="button button-dark" onClick={startNewProduct}>Add a product <span>+</span></button>}
        </div>

        {error && <p className="portal-error" role="alert">{error}</p>}
        {notice && <p className="admin-notice" role="status">{notice}</p>}

        {activeTab === "products" ? (
          <div className="admin-products-layout">
            <div className="admin-product-list">
              {sortProductsByNewest(products).map((product) => (
                <article className="admin-product-row" key={product.id}>
                  <img src={product.image} alt="" />
                  <div className="admin-product-info">
                    <span>{product.category}</span>
                    <h3>{product.name}</h3>
                    <p>{product.description}</p>
                    <small className={getProductStock(product) === 0 ? "admin-stock-count sold-out" : "admin-stock-count"}>
                      {getProductStock(product) === 0 ? "Sold out" : `${getProductStock(product)} in stock`}
                    </small>
                  </div>
                  <b>${product.price.toFixed(2)}</b>
                  <div className="admin-row-actions">
                    <button type="button" onClick={() => editProduct(product)}>Edit</button>
                    <button type="button" onClick={() => deleteProduct(product)}>Remove</button>
                  </div>
                </article>
              ))}
              {products.length === 0 && <div className="orders-empty"><h3>Your catalog is ready for its first product.</h3><button className="button button-dark" onClick={startNewProduct}>Add a product <span>+</span></button></div>}
            </div>
            <form className="product-editor" id="product-editor" onSubmit={saveProduct}>
              <p className="eyebrow">{editingId ? "Edit the details" : "Add something lovely"}</p>
              <h2>{editingId ? "Update product" : "New product"}</h2>
              <label className="field-label">Product name
                <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} maxLength={90} required />
              </label>
              <div className="form-pair">
                <label className="field-label">Category
                  <input value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} list="product-categories" maxLength={40} required />
                  <datalist id="product-categories">{Array.from(new Set(products.map((product) => product.category))).map((category) => <option value={category} key={category} />)}</datalist>
                </label>
                <label className="field-label">Price
                  <input type="number" min="0.01" step="0.01" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} required />
                </label>
              </div>
              <label className="field-label">Quantity in stock
                <input type="number" min="0" step="1" value={draft.stockQuantity} onChange={(event) => setDraft({ ...draft, stockQuantity: event.target.value })} required />
              </label>
              <label className="field-label">Description
                <textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} rows={3} maxLength={180} required />
              </label>
              <label className="field-label">Image URL <span>OPTIONAL</span>
                <input type="url" value={draft.image} onChange={(event) => setDraft({ ...draft, image: event.target.value })} placeholder="https://…" />
              </label>
              <label className="field-label">Gallery image URLs <span>ONE PER LINE</span>
                <textarea value={draft.gallery} onChange={(event) => setDraft({ ...draft, gallery: event.target.value })} rows={2} placeholder="https://example.com/photo-2.jpg" />
              </label>
              <label className="field-label">Upload gallery photos from your device
                <input type="file" accept="image/*" multiple disabled={uploadingImages} onChange={(event) => handleImageUpload(event, { type: "gallery" })} />
              </label>
              {draft.galleryUploads.length > 0 && (
                <div className="admin-image-previews">
                  {draft.galleryUploads.map((image, index) => (
                    <div className="admin-image-preview" key={`${index}-${image.length}`}>
                      <img src={image} alt={`Uploaded product photo ${index + 1}`} />
                      <button type="button" disabled={uploadingImages} onClick={() => setDraft({
                        ...draft,
                        galleryUploads: draft.galleryUploads.filter((_, imageIndex) => imageIndex !== index),
                      })}>Remove</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="admin-color-options">
                <div className="admin-color-options-heading">
                  <div><b>Color options</b><span>Choose a swatch and add photos for each color.</span></div>
                  <button type="button" className="text-button" disabled={uploadingImages} onClick={() => setDraft({
                    ...draft,
                    colors: [...draft.colors, { name: "", hex: "#59724f" }],
                  })}>+ Add color</button>
                </div>
                {draft.colors.map((option, index) => (
                  <section className="admin-color-option" key={index}>
                    <div className="admin-color-option-fields">
                      <label className="field-label">Color name
                        <input value={option.name} maxLength={35} disabled={uploadingImages} onChange={(event) => updateColor(index, { name: event.target.value })} placeholder="Forest green" />
                      </label>
                      <label className="field-label">Color swatch
                        <input type="color" value={option.hex} disabled={uploadingImages} onChange={(event) => updateColor(index, { hex: event.target.value })} />
                      </label>
                      <button type="button" className="text-button remove-color-option" disabled={uploadingImages} onClick={() => setDraft({
                        ...draft,
                        colors: draft.colors.filter((_, colorIndex) => colorIndex !== index),
                      })}>Remove</button>
                    </div>
                    <label className="field-label">{option.name || `Color ${index + 1}`} gallery URLs <span>ONE PER LINE</span>
                      <textarea
                        value={(option.images || []).filter((image) => !image.startsWith("data:image/")).join("\n")}
                        onChange={(event) => {
                          const urls = event.target.value.split(/\r?\n/).map((image) => image.trim()).filter(Boolean);
                          const uploads = (option.images || []).filter((image) => image.startsWith("data:image/"));
                          updateColor(index, { images: [...urls, ...uploads] });
                        }}
                        rows={2}
                        placeholder="https://example.com/forest-color.jpg"
                      />
                    </label>
                    <label className="field-label">Upload {option.name || "color"} photos from your device
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={uploadingImages || !option.name.trim()}
                        onChange={(event) => handleImageUpload(event, { type: "color", index })}
                      />
                    </label>
                    {(option.images || []).some((image) => image.startsWith("data:image/")) && (
                      <div className="admin-image-previews">
                        {(option.images || []).map((image, imageIndex) =>
                          image.startsWith("data:image/") ? (
                            <div className="admin-image-preview" key={`${imageIndex}-${image.length}`}>
                              <img src={image} alt={`${option.name} variant photo`} />
                              <button type="button" disabled={uploadingImages} onClick={() => removeColorImage(index, imageIndex)}>Remove</button>
                            </div>
                          ) : null,
                        )}
                      </div>
                    )}
                  </section>
                ))}
              </div>
              <label className="field-label">Size choices <span>COMMA-SEPARATED</span>
                <input value={draft.sizes} onChange={(event) => setDraft({ ...draft, sizes: event.target.value })} placeholder="Small, Medium, Large" />
              </label>
              <div className="form-pair">
                <label className="field-label">Image background
                  <input type="color" value={draft.color} onChange={(event) => setDraft({ ...draft, color: event.target.value })} />
                </label>
                <label className="field-label">Product label <span>OPTIONAL</span>
                  <input value={draft.tag} onChange={(event) => setDraft({ ...draft, tag: event.target.value })} placeholder="Bestseller" maxLength={25} />
                </label>
              </div>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="submit" className="button button-dark" disabled={uploadingImages}>{uploadingImages ? "Preparing images…" : editingId ? "Save changes" : "Add to catalog"} <span>↗</span></button>
              {editingId && <button type="button" className="text-button cancel-edit" disabled={uploadingImages} onClick={() => { setEditingId(""); setDraft(emptyDraft); setError(""); }}>Cancel editing</button>}
            </form>
          </div>
        ) : activeTab === "delivery" ? (
          <div className="admin-delivery-people">
            {deliveryPeople.length === 0 ? (
              <div className="orders-empty"><h3>No delivery applications yet.</h3><p>Verified customers can apply from the delivery portal.</p><a className="button button-outline" href="/delivery">Open delivery portal <span>↗</span></a></div>
            ) : deliveryPeople.map((person) => (
              <article className="admin-driver-row" key={person.id}>
                <div><p>{person.active ? "APPROVED" : "AWAITING APPROVAL"}</p><h3>{person.name}</h3><span>{person.phone}</span></div>
                <button type="button" className={`button ${person.active ? "button-outline" : "button-dark"}`} onClick={() => void setDeliveryApproval(person, !person.active)}>
                  {person.active ? "Deactivate" : "Approve"}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <>
          {notifications.length > 0 && (
            <section className="account-notifications" aria-label="Delivery notifications">
              <p className="eyebrow">Delivery notifications</p>
              {notifications.map((notification) => (
                <article className={`account-notification${notification.readAt ? " read" : ""}`} key={notification.id}>
                  <p>{notification.message}</p><span>{new Date(notification.createdAt).toLocaleString()}</span>
                  {!notification.readAt && <button type="button" onClick={() => void markAdminNotificationRead(notification)}>Mark read</button>}
                </article>
              ))}
            </section>
          )}
          <div className="admin-orders">
            {orders.length === 0 ? (
              <div className="orders-empty"><span>♡</span><h3>No orders yet.</h3><p>Customer orders will appear here with delivery controls and a tracking QR.</p><a className="button button-dark" href="/">Go to the shop <span>↗</span></a></div>
            ) : orders.slice().sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt)).map((order) => {
              const changes = getOrderDraft(order);
              const total = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
              return (
                <article className="admin-order-card" key={order.id}>
                  <div className="admin-order-main">
                    <div className="admin-order-heading">
                      <div><p className="eyebrow">Order received</p><h2>{order.orderNumber}</h2><span>{new Date(order.placedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span></div>
                      <span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status}</span>
                    </div>
                    <div className="admin-customer"><b>{order.customer.name}</b><span>{order.customer.email || order.customer.phone}</span></div>
                    {order.delivery && (
                      <div className="admin-delivery-details">
                        <p className="eyebrow">Deliver to</p>
                        <b>{order.delivery.recipientName}</b>
                        <span>{order.delivery.phone}</span>
                        <address>
                          {order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}<br />
                          {order.delivery.city}, {order.delivery.region} {order.delivery.postalCode}<br />
                          {order.delivery.country}
                        </address>
                      </div>
                    )}
                    <div className="admin-order-lines">
                      {order.items.map((item, index) => <div key={`${order.id}-${item.id}-${index}`}><span>{item.name} × {item.quantity}{item.options && Object.entries(item.options).map(([name, value]) => <small className="order-option" key={name}>{name}: {value}</small>)}</span><b>${(item.price * item.quantity).toFixed(2)}</b></div>)}
                      <div className="admin-order-total"><span>Total</span><b>${total.toFixed(2)}</b></div>
                    </div>
                    {order.status === "Delivered" ? (
                      <p className="delivery-complete-note">Recipient confirmed delivery. Order updates are locked.</p>
                    ) : <div className="delivery-editor">
                      <label className="field-label">Delivery status
                        <select value={changes.status} onChange={(event) => setOrderDrafts({ ...orderDrafts, [order.id]: { ...changes, status: event.target.value as OrderDraft["status"] } })}>
                          {statuses.map((status) => <option value={status} key={status}>{status}</option>)}
                        </select>
                      </label>
                      <label className="field-label">Delivery person
                        <select value={changes.driverId} onChange={(event) => setOrderDrafts({ ...orderDrafts, [order.id]: { ...changes, driverId: event.target.value } })}>
                          <option value="">Unassigned</option>
                          {deliveryPeople.map((person) => <option value={person.id} key={person.id}>{person.name} · {person.phone}</option>)}
                        </select>
                      </label>
                      <label className="field-label">Carrier tracking number
                        <input value={changes.trackingNumber} onChange={(event) => setOrderDrafts({ ...orderDrafts, [order.id]: { ...changes, trackingNumber: event.target.value } })} placeholder="Add tracking number" maxLength={80} />
                      </label>
                      <button type="button" className="button button-dark" onClick={() => saveOrder(order)}>Save delivery update <span>→</span></button>
                    </div>}
                  </div>
                  <aside className={`admin-order-qr${printingOrderId === order.id ? " print-target" : ""}`}>
                    <QRCodeSVG value={`${siteOrigin}${order.giftId ? `/gift/${order.giftId}` : `/account?order=${order.id}`}`} size={132} level="M" includeMargin />
                    <b>{order.giftId ? "GIFT MESSAGE" : "ORDER TRACKING"}</b>
                    <span>{order.giftId ? "Print and attach to the parcel. Recipient signs in and enters the gift password." : "Scan to view this order in the customer account on this browser."}</span>
                    <button type="button" className="text-button print-order-qr" onClick={() => { setPrintingOrderId(order.id); window.setTimeout(() => window.print(), 100); }}>Print QR <span>⌘P</span></button>
                  </aside>
                </article>
              );
            })}
          </div>
          </>
        )}
      </section>
      <footer className="portal-footer"><a href="/">← Back to the shop</a><a href="/delivery">Delivery person portal</a></footer>
    </main>
  );
}
