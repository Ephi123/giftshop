"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import type { GiftRecord } from "./lib/gifts";
import SiteHeader from "./components/SiteHeader";
import MessageRecorder from "./components/MessageRecorder";
import { usePricing } from "./lib/usePricing";
import { CharacterCount, FieldError, FieldHint, SubmitButton, readApiError, useFormValidation } from "./components/form";
import { limits, validateDelivery, validateGiftMessage } from "./lib/validation";
import {
  cartStorageKey,
  addProductToCart,
  defaultProductOptions,
  formatPrice,
  getProductStock,
  productImageForOptions,
  ProductStockLimitError,
  readCart,
  sortProductsByNewest,
} from "./lib/shop";
import type { CartState, CustomerAccount, DeliveryAddress, Product } from "./lib/shop";
const emptyDelivery: DeliveryAddress = {
  recipientName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  city: "Addis Ababa",
  region: "",
  postalCode: "",
  country: "Ethiopia",
};

function unlockPreset(kind: "soon" | "tomorrow" | "weekend"): string {
  const date = new Date();
  if (kind === "soon") return localDateTimeValue(new Date(date.getTime() + 10 * 60_000));
  if (kind === "tomorrow") {
    date.setDate(date.getDate() + 1);
    date.setHours(9, 0, 0, 0);
    return localDateTimeValue(date);
  }
  const daysToSaturday = (6 - date.getDay() + 7) % 7 || 7;
  date.setDate(date.getDate() + daysToSaturday);
  date.setHours(10, 0, 0, 0);
  return localDateTimeValue(date);
}

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function localDateTimeValue(date: Date) {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return adjusted.toISOString().slice(0, 16);
}

export default function Home() {
  const { data: session } = useSession();
  const [products, setProducts] = useState<Product[]>([]);
  const [activeCategory, setActiveCategory] = useState("Everything");
  const [cart, setCart] = useState<CartState>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [note, setNote] = useState("");
  const [password, setPassword] = useState("");
  const [unlockAt, setUnlockAt] = useState(() => {
    const soon = new Date(Date.now() + 5 * 60_000);
    return localDateTimeValue(soon);
  });
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaData, setMediaData] = useState("");
  const { pricing, price, rateNote } = usePricing();
  const [gift, setGift] = useState<GiftRecord | null>(null);
  const [checkoutGift, setCheckoutGift] = useState<GiftRecord | null>(null);
  const [delivery, setDelivery] = useState<DeliveryAddress>(emptyDelivery);
  const [checkoutError, setCheckoutError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [mediaPreview, setMediaPreview] = useState("");
  const [showGiftPassword, setShowGiftPassword] = useState(false);
  const [notifyRecipient, setNotifyRecipient] = useState(true);
  const deliveryForm = useFormValidation(delivery, validateDelivery);
  const giftForm = useFormValidation(
    { note, password, unlockAt, media: mediaFile ? { type: mediaFile.type, size: mediaFile.size } : null },
    (values) => validateGiftMessage({ ...values, unlockAt: values.unlockAt ? new Date(values.unlockAt).toISOString() : "" }),
  );
  const customer: CustomerAccount | null = session?.user?.id && session.user.phoneVerified
    ? {
        id: session.user.id,
        name: session.user.name || "Mesbo customer",
        ...(session.user.email ? { email: session.user.email } : {}),
        ...(session.user.phone ? { phone: session.user.phone } : {}),
        provider: session.user.email ? "google" : "phone",
      }
    : null;

  useEffect(() => {
    try {
      setCart(readCart());
    } catch {
      setNotice("Saved cart data couldn't be loaded in this browser.");
    }

    void fetch("/api/products")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("The gift catalog couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The gift catalog response was invalid.");
        setProducts(result as Product[]);
      })
      .catch(() => setNotice("The gift catalog couldn't be loaded. Please try again later."))
      .finally(() => setCatalogLoading(false));

    const url = new URL(window.location.href);
    if (url.searchParams.get("checkout") === "1") setCartOpen(true);
    if (url.searchParams.get("bag") === "1") setCartOpen(true);
    const onStorage = (event: StorageEvent) => {
      try {
        if (event.key === cartStorageKey) setCart(readCart());
      } catch {
        setNotice("Cart data changed but couldn't be read.");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!mediaFile) {
      setMediaPreview("");
      return;
    }
    const url = URL.createObjectURL(mediaFile);
    setMediaPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaFile]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (composerOpen) closeComposer();
      else if (checkoutOpen) closeCheckout();
      else if (cartOpen) setCartOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const locked = cartOpen || checkoutOpen || composerOpen;
    document.body.style.overflow = locked ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [cartOpen, checkoutOpen, composerOpen]);

  const visibleProducts = useMemo(
    () => {
      const availableProducts = sortProductsByNewest(
        products.filter((product) => getProductStock(product) > 0),
      );
      return activeCategory === "Everything"
        ? availableProducts
        : availableProducts.filter((product) => product.category === activeCategory);
    },
    [activeCategory, products],
  );
  const categories = [
    "Everything",
    ...Array.from(new Set(
      products.filter((product) => getProductStock(product) > 0).map((product) => product.category),
    )),
  ];

  const cartItems = Object.entries(cart).flatMap(([key, line]) => {
    const product = products.find((item) => item.id === line.productId);
    return product ? [{ key, line, product }] : [];
  });
  const cartCount = cartItems.reduce((sum, item) => sum + item.line.quantity, 0);
  const cartTotal = cartItems.reduce(
    (sum, item) => sum + item.product.price * item.line.quantity,
    0,
  );

  function persistCart(next: CartState): boolean {
    setCart(next);
    try {
      window.localStorage.setItem(cartStorageKey, JSON.stringify(next));
      return true;
    } catch {
      setNotice("Your cart couldn't be saved in this browser.");
      return false;
    }
  }

  async function addToCart(product: Product, options = defaultProductOptions(product)) {
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}`);
      const latestProduct = response.ok ? (await response.json() as Product) : null;
      if (!latestProduct) throw new Error("This product is no longer available.");
      const next = addProductToCart(cart, latestProduct, options);
      if (persistCart(next)) setNotice(`${product.name} added to your bag`);
    } catch (error) {
      setNotice(error instanceof ProductStockLimitError ? error.message : "The product couldn't be added to your bag.");
    }
  }

  function updateQuantity(cartKey: string, change: number) {
    const line = cart[cartKey];
    if (!line) return;
    const quantity = line.quantity + change;
    const product = products.find((item) => item.id === line.productId);
    if (change > 0 && product) {
      const otherQuantity = Object.entries(cart).reduce(
        (total, [key, entry]) =>
          total + (key !== cartKey && entry.productId === product.id ? entry.quantity : 0),
        0,
      );
      const maxLineQuantity = getProductStock(product) - otherQuantity;
      if (quantity > maxLineQuantity) {
        setNotice(`Only ${Math.max(0, maxLineQuantity)} ${product.name} can be in your bag.`);
        return;
      }
    }
    const next = { ...cart };
    if (quantity <= 0) delete next[cartKey];
    else next[cartKey] = { ...line, quantity };
    persistCart(next);
  }

  function beginCheckout() {
    if (!customer) {
      window.location.href = "/account?return=checkout";
      return;
    }
    if (cartItems.length === 0) {
      setNotice("Add a gift to your bag before checking out.");
      return;
    }
    setCheckoutError("");
    setCartOpen(false);
    setCheckoutOpen(true);
  }

  function beginGiftCheckout() {
    if (cartItems.length === 0) {
      setNotice("Add a gift to your bag before attaching a video or voice note.");
      document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    beginCheckout();
  }

  function openGiftComposer() {
    if (!checkoutOpen || cartItems.length === 0) {
      setNotice("Add a gift to your bag before attaching a video or voice note.");
      return;
    }
    setCheckoutError("");
    setRecipient(delivery.recipientName.trim());
    setComposerOpen(true);
  }

  function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCheckoutError("");
    if (!customer) {
      setCheckoutError("Sign in to your account before placing an order.");
      return;
    }
    if (!Object.keys(cart).length) {
      setCheckoutError("Your bag is empty. Add a gift before checking out.");
      return;
    }
    if (!deliveryForm.check(event)) {
      setCheckoutError("Please fix the highlighted details.");
      return;
    }
    if (checkoutGift && Date.parse(checkoutGift.unlockAt) < Date.now() - 60_000) {
      setCheckoutError("Your message's unlock time has passed. Remove it and attach it again with a new time.");
      return;
    }
    void submitOrder();
  }

  async function submitOrder() {
    setCheckoutError("");
    setPlacingOrder(true);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: Object.values(cart).map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            options: line.options,
          })),
          delivery: Object.fromEntries(
            Object.entries(delivery).map(([key, value]) => [key, value.trim()]),
          ),
          ...(checkoutGift ? { gift: checkoutGift } : {}),
        }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Your order couldn't be placed."));
      const order = await response.json() as { id: string; orderNumber: string; giftId?: string; recipientNotified?: boolean; paymentRequired?: boolean; checkoutUrl?: string };
      let cartCleared = true;
      try {
        window.localStorage.removeItem(cartStorageKey);
      } catch {
        cartCleared = false;
      }
      setCart({});
      if (order.paymentRequired && order.checkoutUrl) {
        // Off to Chapa's checkout page; it returns to /checkout/complete.
        window.location.assign(order.checkoutUrl);
        return;
      }
      void fetch("/api/products")
        .then((catalogResponse) => catalogResponse.json())
        .then((catalog: unknown) => {
          if (Array.isArray(catalog)) setProducts(catalog as Product[]);
        })
        .catch(() => setNotice("Order placed; reload to see the updated stock."));
      setCheckoutOpen(false);
      setCheckoutGift(null);
      setDelivery(emptyDelivery);
      deliveryForm.reset();
      resetComposerFields();
      setRecipient("");
      setNotice(
        `Order ${order.orderNumber} placed${order.giftId ? ` with your message${order.recipientNotified ? ". We texted the recipient that a gift is on the way" : ""}` : ""}. Track it in My orders.${cartCleared ? "" : " Your bag could not be cleared; do not place this order again."}`,
      );
    } catch (submitError) {
      setCheckoutError(
        submitError instanceof Error
          ? submitError.message
          : "Your order and inventory update could not be saved.",
      );
    } finally {
      setPlacingOrder(false);
    }
  }

  function resetComposerFields() {
    setGift(null);
    setMediaFile(null);
    setMediaData("");
    setNote("");
    setPassword("");
    setShowGiftPassword(false);
    setNotifyRecipient(true);
    setUnlockAt(unlockPreset("soon"));
    setFormError("");
    giftForm.reset();
  }

  function attachGiftToOrder() {
    if (!gift || !checkoutOpen || cartItems.length === 0) {
      setFormError("Add a gift to your order before attaching this message.");
      return;
    }
    setCheckoutGift(gift);
    setComposerOpen(false);
    resetComposerFields();
    setCheckoutError("");
  }

  function acceptMediaFile(file: File | null) {
    setFormError("");
    setGift(null);
    setMediaFile(null);
    setMediaData("");
    if (!file) return;
    const mediaErrors = validateGiftMessage({ note: "", password: "xxxx", unlockAt: new Date(Date.now() + 3_600_000).toISOString(), media: { type: file.type, size: file.size } });
    if (mediaErrors.media) {
      setFormError(mediaErrors.media);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setMediaFile(file);
        setMediaData(reader.result);
      } else {
        setFormError("We couldn't read that file. Please choose another one.");
      }
    };
    reader.onerror = () => setFormError("We couldn't read that file. Please try again.");
    reader.readAsDataURL(file);
  }

  function handleMediaChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    acceptMediaFile(file);
  }

  function createGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    if (!checkoutOpen || cartItems.length === 0) {
      setFormError("Add a gift to your order before uploading a message.");
      return;
    }
    if (!giftForm.check(event)) return;
    if (!mediaFile || !mediaData) {
      setFormError("Your file is still loading. Try again in a moment.");
      return;
    }
    const record: GiftRecord = {
      id: crypto.randomUUID(),
      recipient: recipient.trim() || delivery.recipientName.trim(),
      note: note.trim(),
      password,
      unlockAt: new Date(unlockAt).toISOString(),
      mediaName: mediaFile.name,
      mediaType: mediaFile.type.startsWith("video/") ? "video" : "audio",
      mediaData,
      notifyRecipient,
    };
    setGift(record);
  }

  function closeComposer() {
    setComposerOpen(false);
    resetComposerFields();
  }

  function closeCheckout() {
    setCheckoutOpen(false);
    setCheckoutGift(null);
    setComposerOpen(false);
    resetComposerFields();
    setCheckoutError("");
  }

  const deliveryField = (name: keyof DeliveryAddress) => ({
    value: delivery[name],
    onChange: (event: ChangeEvent<HTMLInputElement>) => setDelivery({ ...delivery, [name]: event.target.value }),
    ...deliveryForm.field(name, "delivery"),
  });

  return (
    <main>
      <div className="ethiopian-color-band home-ethiopian-band" aria-hidden="true" />
      <div className="announcement">
        <span>A little extra love, with every order</span>
        <span className="announcement-divider">✳</span>
        <span>Thoughtful gifts, delivered with care</span>
      </div>

      <SiteHeader active="shop" bagCount={cartCount} onOpenBag={() => setCartOpen(true)} onAddMessage={beginGiftCheckout} />

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-mark">✳</span> Made for the moments that matter</p>
          <h1>A little something<br />that says <em>a lot.</em></h1>
          <p className="hero-description">
            Lovely things for your favorite people — made more meaningful with a message from you.
          </p>
          <div className="hero-actions">
            <a className="button button-dark" href="#shop">Find their something <span>↗</span></a>
            <button type="button" className="text-button" onClick={beginGiftCheckout}>
              Add a message with a gift <span>→</span>
            </button>
          </div>
          <div className="hero-footnote">
            <span className="avatar-stack" aria-hidden="true"><i>J</i><i>A</i><i>M</i></span>
            <span>Little joys, sent with love <b>♥</b></span>
          </div>
        </div>
        <div className="hero-visual">
          <img
            src="https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=1500&q=90"
            alt="A carefully wrapped gift with flowers"
          />
          <div className="hero-note">
            <span className="note-star">✳</span>
            <span>A gift is nice.<br /><em>A message is forever.</em></span>
          </div>
          <div className="hero-image-label">THE ART OF GIVING, A LITTLE MORE PERSONALLY</div>
        </div>
        <div className="hero-side-label">GOOD THINGS, THOUGHTFULLY GATHERED — EST. 2024</div>
      </section>

      <section className="promise-strip" aria-label="Our promises">
        <div><span className="promise-icon">✿</span><span>Thoughtfully picked<br /><b>never just another thing</b></span></div>
        <div><span className="promise-icon">♡</span><span>Made more personal<br /><b>add your own message</b></span></div>
        <div><span className="promise-icon">⌁</span><span>Ready to make them smile<br /><b>beautifully gift-wrapped</b></span></div>
      </section>

      <section className="shop-section" id="shop">
        <div className="section-heading">
          <div>
            <p className="eyebrow">A good place to start</p>
            <h2>Small things.<br /><em>Big feelings.</em></h2>
          </div>
          <p className="section-aside">For birthdays, just-because days,<br />and all the days in between.</p>
        </div>
        <div className="category-row" aria-label="Filter products by category">
          {categories.map((category) => (
            <button
              type="button"
              key={category}
              className={`category-chip${activeCategory === category ? " active" : ""}`}
              onClick={() => setActiveCategory(category)}
              aria-pressed={activeCategory === category}
            >
              {category}
            </button>
          ))}
          <span className="product-count">{catalogLoading ? "Loading…" : `${visibleProducts.length} lovely ${visibleProducts.length === 1 ? "thing" : "things"}`}</span>
        </div>
        {catalogLoading ? (
          <div className="product-grid" aria-busy="true" aria-label="Loading gifts">
            {Array.from({ length: 6 }, (_, index) => (
              <div className="product-card skeleton-card" key={index}>
                <div className="product-image skeleton" />
                <div className="skeleton skeleton-line" />
                <div className="skeleton skeleton-line short" />
              </div>
            ))}
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="orders-empty catalog-empty"><span>♡</span><h3>New gifts are on their way.</h3><p>Our shelves are being restocked. Check back soon.</p></div>
        ) : (
        <div className="product-grid">
          {visibleProducts.map((product, index) => (
            <article className="product-card" key={product.id}>
              <div className="product-image" style={{ backgroundColor: product.color }}>
                <a className="product-image-link" href={`/product/${product.id}`} aria-label={`View ${product.name}`}>
                  <img src={product.image} alt={product.name} loading="lazy" />
                </a>
                {product.tag && <span className="product-tag">{product.tag}</span>}
                <button
                  type="button"
                  className="quick-add"
                  onClick={() => addToCart(product)}
                  aria-label={`Add ${product.name} to bag`}
                >+</button>
                <span className="image-index">0{index + 1}</span>
              </div>
              <div className="product-details">
                <div><a className="product-title-link" href={`/product/${product.id}`}><h3>{product.name}</h3></a><span className="product-price">{price(product.price)}</span></div>
                <p>{product.description}</p>
              </div>
            </article>
          ))}
        </div>
        )}
        <div className="shop-footer">
          <span>Something for every kind of someone.</span>
          <button className="text-button" type="button" onClick={() => { setActiveCategory("Everything"); document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" }); }}>
            See all the lovely things <span>→</span>
          </button>
        </div>
      </section>

      <section className="keepsake-section" id="story">
        <div className="keepsake-art">
          <img
            src="https://images.unsplash.com/photo-1511988617509-a57c8a288659?auto=format&fit=crop&w=1200&q=85"
            alt="Friends celebrating a special moment together"
            loading="lazy"
          />
          <div className="keepsake-stamp">A LITTLE<br />NOTE FROM<br />YOU <span>♡</span></div>
        </div>
        <div className="keepsake-copy">
          <p className="eyebrow">Your voice. Their favorite gift.</p>
          <h2>Some things are<br />better <em>heard.</em></h2>
          <p>
            Tuck a video or voice note into your gift. Add a password and choose the perfect
            moment for it to unlock. We print a QR card for the parcel — they scan it, confirm
            their phone number, enter your password, and your message plays. You&apos;ll be told
            when the gift arrives and when they open it.
          </p>
          <div className="steps">
            <div><span>01</span><b>Record a little love</b></div>
            <div><span>02</span><b>Pick the perfect moment</b></div>
            <div><span>03</span><b>They scan, unlock & smile</b></div>
          </div>
          <button className="button button-dark" type="button" onClick={beginGiftCheckout}>
            Add a message with a gift <span>↗</span>
          </button>
          <small className="demo-caption">Gift messages are stored securely and unlock only for the recipient.</small>
        </div>
      </section>

      <footer className="site-footer">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span>Good things, thoughtfully gathered.</span>
        <span>Made for giving, with love © {new Date().getFullYear()}</span>
      </footer>

      {notice && <div className="toast" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}

      {cartOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setCartOpen(false);
        }}>
          <aside className="side-panel cart-panel" aria-label="Your bag">
            <div className="panel-heading">
              <div><p className="eyebrow">A good choice</p><h2>Your bag <span>({cartCount})</span></h2></div>
              <button type="button" className="close-button" onClick={() => setCartOpen(false)} aria-label="Close bag">×</button>
            </div>
            {cartItems.length === 0 ? (
              <div className="empty-cart"><span>♡</span><h3>A little room for something lovely.</h3><p>Your bag is taking a well-deserved breather.</p><button className="button button-dark" onClick={() => { setCartOpen(false); document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" }); }}>Find a gift <span>→</span></button></div>
            ) : (
              <>
                <div className="cart-list">
                  {cartItems.map(({ key, line, product }) => (
                    <div className="cart-item" key={key}>
                      <img src={productImageForOptions(product, line.options)} alt="" />
                      <div className="cart-item-info"><h3>{product.name}</h3>{Object.entries(line.options).map(([name, value]) => <small className="cart-option" key={name}>{name}: {value}</small>)}<span>{price(product.price)}</span><div className="quantity-control"><button aria-label={`Remove one ${product.name}`} onClick={() => updateQuantity(key, -1)}>−</button><span>{line.quantity}</span><button aria-label={`Add one ${product.name}`} onClick={() => updateQuantity(key, 1)}>+</button></div></div>
                    </div>
                  ))}
                </div>
                <div className="cart-summary"><div><span>Subtotal</span><b>{price(cartTotal)}</b></div><p>{customer ? "Add their delivery details before placing your order." : "Create an account and verify your phone before checkout."}</p><button type="button" className="button button-dark checkout-button" onClick={beginCheckout}>{customer ? "Add delivery details" : "Sign in to checkout"} <span>↗</span></button><small>{pricing.onlinePayment ? `Pay securely with Chapa${pricing.currency === "USD" ? " in US dollars" : " in birr"}` : "Online payment isn\u2019t connected yet"}</small></div>
              </>
            )}
          </aside>
        </div>
      )}

      {checkoutOpen && (
        <div className="modal-backdrop checkout-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeCheckout();
        }}>
          <section className="checkout-modal" aria-labelledby="checkout-title">
            <button type="button" className="close-button modal-close" onClick={closeCheckout} aria-label="Close checkout">×</button>
            <div className="checkout-intro">
              <p className="eyebrow"><span className="eyebrow-mark">✳</span> Sending a little love</p>
              <h2 id="checkout-title">Where should<br /><em>their gift go?</em></h2>
              <p>We&apos;ll need their delivery details so this little something finds the right doorstep.</p>
            </div>
            <form className="delivery-form" onSubmit={placeOrder} noValidate>
              <div className="delivery-section-heading">
                <span>01</span><b>Recipient & delivery</b>
              </div>
              <div className="delivery-fields">
                <label className="field-label">Recipient&apos;s full name
                  <input {...deliveryField("recipientName")} autoComplete="shipping name" maxLength={limits.recipientName.max} placeholder="e.g. Hanna Tesfaye" />
                  <FieldError idPrefix="delivery" name="recipientName" message={deliveryForm.errors.recipientName} />
                </label>
                <label className="field-label">Recipient&apos;s phone number
                  <input {...deliveryField("phone")} type="tel" inputMode="tel" autoComplete="shipping tel" placeholder="0912 345 678" maxLength={25} />
                  {deliveryForm.errors.phone
                    ? <FieldError idPrefix="delivery" name="phone" message={deliveryForm.errors.phone} />
                    : <FieldHint>They&apos;ll get the delivery code{checkoutGift ? " and gift link" : ""} on this number.</FieldHint>}
                </label>
                <label className="field-label full-width">Street address or landmark
                  <input {...deliveryField("addressLine1")} autoComplete="shipping address-line1" maxLength={limits.addressLine1.max} placeholder="e.g. Bole, near Edna Mall" />
                  <FieldError idPrefix="delivery" name="addressLine1" message={deliveryForm.errors.addressLine1} />
                </label>
                <label className="field-label full-width">House, apartment, floor <span>OPTIONAL</span>
                  <input {...deliveryField("addressLine2")} autoComplete="shipping address-line2" maxLength={limits.addressLine2.max} placeholder="e.g. House no. 214, 3rd floor" />
                  <FieldError idPrefix="delivery" name="addressLine2" message={deliveryForm.errors.addressLine2} />
                </label>
                <label className="field-label">City
                  <input {...deliveryField("city")} autoComplete="shipping address-level2" maxLength={limits.city.max} />
                  <FieldError idPrefix="delivery" name="city" message={deliveryForm.errors.city} />
                </label>
                <label className="field-label">Sub-city / region
                  <input {...deliveryField("region")} autoComplete="shipping address-level1" maxLength={limits.region.max} placeholder="e.g. Bole" />
                  <FieldError idPrefix="delivery" name="region" message={deliveryForm.errors.region} />
                </label>
                <label className="field-label">Postal code <span>OPTIONAL</span>
                  <input {...deliveryField("postalCode")} autoComplete="shipping postal-code" maxLength={limits.postalCode.max} />
                  <FieldError idPrefix="delivery" name="postalCode" message={deliveryForm.errors.postalCode} />
                </label>
                <label className="field-label">Country
                  <input {...deliveryField("country")} autoComplete="shipping country-name" maxLength={limits.country.max} />
                  <FieldError idPrefix="delivery" name="country" message={deliveryForm.errors.country} />
                </label>
              </div>

              <div className="delivery-section-heading gift-attach-heading">
                <span>02</span><b>Add a private video or voice note</b><em>OPTIONAL</em>
              </div>
              {checkoutGift ? (
                <div className="attached-gift">
                  <span className="attached-gift-icon">✓</span>
                  <div><b>{checkoutGift.mediaType === "video" ? "Video" : "Voice"} message · {checkoutGift.mediaName}</b><small>Opens {new Date(checkoutGift.unlockAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · we print a QR card for the parcel</small></div>
                  <button type="button" onClick={() => setCheckoutGift(null)}>Remove</button>
                </div>
              ) : (
                <button type="button" className="attach-gift-button" onClick={openGiftComposer}>
                  <span className="attach-gift-plus">+</span>
                  <span><b>Add a message for them</b><small>Record or upload a video or voice note. They scan the QR on the parcel to open it.</small></span>
                  <span className="attach-gift-arrow">↗</span>
                </button>
              )}

              <div className="checkout-order-total"><span>{cartCount} item{cartCount === 1 ? "" : "s"} · {pricing.onlinePayment ? "to pay" : "subtotal"}</span><b>{price(cartTotal)}</b></div>
              {pricing.currency === "USD" && (
                <p className="checkout-currency-note">
                  You&apos;re shopping from outside Ethiopia, so you pay in <b>US dollars</b>. {rateNote} That is {formatPrice(cartTotal)}.
                </p>
              )}
              {pricing.rateUnavailable && (
                <p className="checkout-currency-note">We couldn&apos;t load today&apos;s US dollar rate, so this order is priced in birr.</p>
              )}
              {checkoutError && <p className="form-error form-error-banner" role="alert">{checkoutError}</p>}
              <SubmitButton busy={placingOrder} busyLabel={pricing.onlinePayment ? "Opening secure payment…" : "Placing your order…"} className="button button-dark place-order-button" arrow="↗">{pricing.onlinePayment ? `Pay ${price(cartTotal)} with Chapa` : "Place order"}</SubmitButton>
              <p className="privacy-note">{pricing.onlinePayment
                ? `You'll finish paying on Chapa's secure page${pricing.currency === "USD" ? " by card" : " with telebirr, CBE Birr, M-Pesa, a bank or a card"}. Your order is confirmed once the payment goes through.`
                : "Your order, recipient details, and attached message are saved securely. No payment is taken online yet."}</p>
            </form>
          </section>
        </div>
      )}

      {composerOpen && checkoutOpen && cartItems.length > 0 && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeComposer();
        }}>
          <section className="composer modal-card" aria-labelledby="composer-title">
            <button type="button" className="close-button modal-close" onClick={closeComposer} aria-label="Close">×</button>
            {!gift ? (
              <>
                <div className="composer-intro">
                  <p className="eyebrow"><span className="eyebrow-mark">✳</span> A keepsake, from you</p>
                  <h2 id="composer-title">Add a little<br /><em>you</em> to their gift.</h2>
                  <p>Record a short video or voice note right here, or upload one from your files. Then choose when and how they can open it. They can send you a thank-you back.</p>
                </div>
                <form className="gift-form" onSubmit={createGift} noValidate>
                  <label className="field-label">Their name <span>OPTIONAL</span>
                    <input value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder={delivery.recipientName || "Who is this little surprise for?"} maxLength={limits.recipientName.max} />
                  </label>
                  <label className="field-label">Your note <span>OPTIONAL</span>
                    <textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="A few words to go with your message..." rows={2} maxLength={limits.giftNote.max} {...giftForm.field("note", "gift")} />
                    <CharacterCount value={note} max={limits.giftNote.max} />
                    <FieldError idPrefix="gift" name="note" message={giftForm.errors.note} />
                  </label>
                  <div className={`media-picker${giftForm.errors.media ? " invalid" : ""}`}>
                    <label className="upload-field">
                      <input type="file" accept="video/*,audio/*" onChange={handleMediaChange} {...giftForm.field("media", "gift")} />
                      <span className="upload-icon">↑</span>
                      <span><b>{mediaFile ? mediaFile.name : "Upload a video or voice file"}</b><small>{mediaFile ? `${mediaFile.type.startsWith("video/") ? "Video" : "Audio"} · ${formatBytes(mediaFile.size)}` : "From your phone or computer · MP4, MOV, WEBM, MP3, M4A · up to 2 MB"}</small></span>
                      <span className="upload-action">{mediaFile ? "Change" : "Browse"}</span>
                    </label>
                    {!mediaFile && (
                      <div className="recorder-row">
                        <MessageRecorder kind="video" onRecorded={acceptMediaFile} />
                        <MessageRecorder kind="audio" onRecorded={acceptMediaFile} />
                      </div>
                    )}
                    {mediaPreview && mediaFile && (
                      <div className="media-preview">
                        {mediaFile.type.startsWith("video/")
                          ? <video src={mediaPreview} controls playsInline preload="metadata" />
                          : <audio src={mediaPreview} controls preload="metadata" />}
                        <button type="button" className="text-button" onClick={() => acceptMediaFile(null)}>Remove</button>
                      </div>
                    )}
                    <FieldError idPrefix="gift" name="media" message={giftForm.errors.media || (formError && !mediaFile ? formError : "")} />
                  </div>
                  <div className="form-pair">
                    <label className="field-label">Opens on
                      <input type="datetime-local" value={unlockAt} min={localDateTimeValue(new Date())} onChange={(event) => setUnlockAt(event.target.value)} {...giftForm.field("unlockAt", "gift")} />
                      <span className="preset-row">
                        <button type="button" onClick={() => setUnlockAt(unlockPreset("soon"))}>On arrival</button>
                        <button type="button" onClick={() => setUnlockAt(unlockPreset("tomorrow"))}>Tomorrow 9:00</button>
                        <button type="button" onClick={() => setUnlockAt(unlockPreset("weekend"))}>Saturday</button>
                      </span>
                      <FieldError idPrefix="gift" name="unlockAt" message={giftForm.errors.unlockAt} />
                    </label>
                    <label className="field-label">Password for them
                      <span className="password-input">
                        <input type={showGiftPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="e.g. a nickname or date" maxLength={limits.giftPassword.max} autoComplete="off" {...giftForm.field("password", "gift")} />
                        <button type="button" onClick={() => setShowGiftPassword((value) => !value)} aria-label={showGiftPassword ? "Hide password" : "Show password"}>{showGiftPassword ? "Hide" : "Show"}</button>
                      </span>
                      {giftForm.errors.password
                        ? <FieldError idPrefix="gift" name="password" message={giftForm.errors.password} />
                        : <FieldHint>Tell them yourself. It&apos;s case-sensitive.</FieldHint>}
                    </label>
                  </div>
                  <label className="notify-recipient">
                    <input type="checkbox" checked={notifyRecipient} onChange={(event) => setNotifyRecipient(event.target.checked)} />
                    <span>
                      <b>Text {(recipient.trim() || delivery.recipientName.trim()).split(" ")[0] || "them"} that a gift is on the way</b>
                      <small>We send an SMS to {delivery.phone.trim() || "their phone"} with a message code and a link to scan the gift&apos;s QR. Untick to keep it a complete surprise.</small>
                    </span>
                  </label>
                  {formError && mediaFile && <p className="form-error" role="alert">{formError}</p>}
                  <button className="button button-dark form-submit" type="submit">Review message <span>↗</span></button>
                  <p className="privacy-note">Only someone signed in with the recipient&apos;s phone number, who knows the password, can open it.</p>
                </form>
              </>
            ) : (
              <div className="gift-created">
                <p className="eyebrow"><span className="eyebrow-mark">✳</span> Ready to attach to their gift</p>
                <h2>Made with <em>love.</em></h2>
                <p className="created-description">Attach this message to your order. Its QR is created after you place the gift order.</p>
                <div className="staged-gift-summary">
                  <b>{gift.mediaName}</b>
                  <span>For {gift.recipient || delivery.recipientName || "your recipient"}</span>
                  <span>Opens {new Date(gift.unlockAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                  <span>Password: <b>{"•".repeat(gift.password.length)}</b> — remember to share it with them</span>
                  <span>{gift.notifyRecipient === false ? "No SMS: it stays a complete surprise" : "We'll text them that a gift is on the way, with a message code"}</span>
                </div>
                <div className="created-actions">
                  <button type="button" className="button button-outline" onClick={() => setGift(null)}>Edit</button>
                  {checkoutOpen && <button type="button" className="button button-dark" onClick={attachGiftToOrder}>Attach to this order <span>✓</span></button>}
                </div>
                <p className="privacy-note">The gift QR is created after you place the order and can be printed from the order in Admin.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
