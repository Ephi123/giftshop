"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import type { GiftRecord } from "./lib/gifts";
import {
  cartStorageKey,
  addProductToCart,
  defaultProductOptions,
  getProductStock,
  productImageForOptions,
  ProductStockLimitError,
  readCart,
  sortProductsByNewest,
} from "./lib/shop";
import type { CartState, CustomerAccount, DeliveryAddress, Product } from "./lib/shop";
const maxMediaBytes = 2 * 1024 * 1024;
const emptyDelivery: DeliveryAddress = {
  recipientName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  region: "",
  postalCode: "",
  country: "",
};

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
  const [gift, setGift] = useState<GiftRecord | null>(null);
  const [checkoutGift, setCheckoutGift] = useState<GiftRecord | null>(null);
  const [delivery, setDelivery] = useState<DeliveryAddress>(emptyDelivery);
  const [checkoutError, setCheckoutError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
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
      .catch(() => setNotice("The gift catalog couldn't be loaded. Please try again later."));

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
      if (persistCart(next)) {
        setNotice(`${product.name} added to your bag`);
        window.setTimeout(() => setNotice(""), 2400);
      }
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
    if (!customer) {
      setCheckoutError("Sign in to your account before placing an order.");
      return;
    }
    const currentCartEntries = Object.entries(cart);
    if (!currentCartEntries.length) {
      setCheckoutError("Your bag is empty. Add a gift before checking out.");
      return;
    }
    void submitOrder();
  }

  async function submitOrder() {
    setCheckoutError("");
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
          delivery: {
            ...delivery,
            recipientName: delivery.recipientName.trim(),
            phone: delivery.phone.trim(),
            addressLine1: delivery.addressLine1.trim(),
            addressLine2: delivery.addressLine2.trim(),
            city: delivery.city.trim(),
            region: delivery.region.trim(),
            postalCode: delivery.postalCode.trim(),
            country: delivery.country.trim(),
          },
          ...(checkoutGift ? { gift: checkoutGift } : {}),
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Your order couldn't be placed.";
        throw new Error(message);
      }
      const order = result as { orderNumber: string };
      let cartCleared = true;
      try {
        window.localStorage.removeItem(cartStorageKey);
      } catch {
        cartCleared = false;
      }
      setCart({});
      void fetch("/api/products")
        .then((catalogResponse) => catalogResponse.json())
        .then((catalog: unknown) => {
          if (Array.isArray(catalog)) setProducts(catalog as Product[]);
        })
        .catch(() => setNotice("Order placed; reload to see the updated stock."));
      setCheckoutOpen(false);
      setCheckoutGift(null);
      setDelivery(emptyDelivery);
      setMediaFile(null);
      setMediaData("");
      setRecipient("");
      setNote("");
      setPassword("");
      setNotice(
        `Order ${order.orderNumber} placed. Track delivery in My account.${cartCleared ? "" : " Your bag could not be cleared; do not place this order again."}`,
      );
    } catch (submitError) {
      setCheckoutError(
        submitError instanceof Error
          ? submitError.message
          : "Your order and inventory update could not be saved.",
      );
    }
  }

  function attachGiftToOrder() {
    if (!gift || !checkoutOpen || cartItems.length === 0) {
      setFormError("Add a gift to your order before attaching this message.");
      return;
    }
    setCheckoutGift(gift);
    setComposerOpen(false);
    setGift(null);
    setMediaFile(null);
    setMediaData("");
    setNote("");
    setPassword("");
    setCheckoutError("");
  }

  function handleMediaChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setFormError("");
    setGift(null);
    setMediaFile(null);
    setMediaData("");
    if (!file) {
      return;
    }
    if (!file.type.startsWith("video/") && !file.type.startsWith("audio/")) {
      setFormError("Choose a video or audio file.");
      event.target.value = "";
      return;
    }
    if (file.size > maxMediaBytes) {
      setFormError("For this browser-only demo, choose a file smaller than 2 MB.");
      event.target.value = "";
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

  function createGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    if (!checkoutOpen || cartItems.length === 0) {
      setFormError("Add a gift to your order before uploading a message.");
      return;
    }
    if (!mediaFile || !mediaData) {
      setFormError("Add a video or audio message to continue.");
      return;
    }
    if (password.trim().length < 4) {
      setFormError("Use a password with at least 4 characters.");
      return;
    }
    if (new Date(unlockAt).getTime() <= Date.now()) {
      setFormError("Choose a time in the future so the surprise stays a surprise.");
      return;
    }
    const record: GiftRecord = {
      id: crypto.randomUUID(),
      recipient: recipient.trim() || delivery.recipientName.trim(),
      note: note.trim(),
      password: password.trim(),
      unlockAt: new Date(unlockAt).toISOString(),
      mediaName: mediaFile.name,
      mediaType: mediaFile.type.startsWith("video/") ? "video" : "audio",
      mediaData,
    };
    setGift(record);
  }

  function closeComposer() {
    setComposerOpen(false);
    setGift(null);
    setMediaFile(null);
    setMediaData("");
    setNote("");
    setPassword("");
    setFormError("");
  }

  function closeCheckout() {
    setCheckoutOpen(false);
    setCheckoutGift(null);
    setComposerOpen(false);
    setGift(null);
    setMediaFile(null);
    setMediaData("");
    setNote("");
    setPassword("");
    setFormError("");
    setCheckoutError("");
  }

  return (
    <main>
      <div className="ethiopian-color-band home-ethiopian-band" aria-hidden="true" />
      <div className="announcement">
        <span>A little extra love, with every order</span>
        <span className="announcement-divider">✳</span>
        <span>Thoughtful gifts, delivered with care</span>
      </div>

      <header className="site-header">
        <a className="wordmark" href="/" aria-label="Mesbo, መስቦ home">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#shop">Shop all</a>
          <a href="#story">Our little story</a>
          <button type="button" className="nav-gift-link" onClick={beginGiftCheckout}>
            Add a message with a gift
          </button>
          <a href="/account">{customer ? "My account" : "Sign in"}</a>
          <a href="/admin" className="admin-nav-link">Admin</a>
        </nav>
        <button
          className="bag-button"
          type="button"
          onClick={() => setCartOpen(true)}
          aria-label={`Open bag, ${cartCount} items`}
        >
          <span>Bag</span>
          <span className="bag-count">{cartCount}</span>
        </button>
      </header>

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
          <span className="product-count">{visibleProducts.length} lovely things</span>
        </div>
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
                <div><a className="product-title-link" href={`/product/${product.id}`}><h3>{product.name}</h3></a><span className="product-price">${product.price}</span></div>
                <p>{product.description}</p>
              </div>
            </article>
          ))}
        </div>
        <div className="shop-footer">
          <span>Something for every kind of someone.</span>
          <button className="text-button" type="button" onClick={() => setNotice("You're already seeing all our little joys.")}>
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
            moment for it to unlock. We&apos;ll make a QR card for the parcel — they&apos;ll sign in
            to their account before entering the password and opening your message.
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
        <span>Made for giving, with love © 2025</span>
      </footer>

      {notice && <div className="toast" role="status">{notice}</div>}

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
                      <div className="cart-item-info"><h3>{product.name}</h3>{Object.entries(line.options).map(([name, value]) => <small className="cart-option" key={name}>{name}: {value}</small>)}<span>${product.price}</span><div className="quantity-control"><button aria-label={`Remove one ${product.name}`} onClick={() => updateQuantity(key, -1)}>−</button><span>{line.quantity}</span><button aria-label={`Add one ${product.name}`} onClick={() => updateQuantity(key, 1)}>+</button></div></div>
                    </div>
                  ))}
                </div>
                <div className="cart-summary"><div><span>Subtotal</span><b>${cartTotal.toFixed(2)}</b></div><p>{customer ? "Add their delivery details before placing your order." : "Create an account and verify your phone before checkout."}</p><button type="button" className="button button-dark checkout-button" onClick={beginCheckout}>{customer ? "Add delivery details" : "Sign in to checkout"} <span>↗</span></button><small>Development checkout · payment is not connected</small></div>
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
            <form className="delivery-form" onSubmit={placeOrder}>
              <div className="delivery-section-heading">
                <span>01</span><b>Recipient & delivery</b>
              </div>
              <div className="delivery-fields">
                <label className="field-label">Recipient&apos;s full name
                  <input value={delivery.recipientName} onChange={(event) => setDelivery({ ...delivery, recipientName: event.target.value })} autoComplete="shipping name" maxLength={90} required />
                </label>
                <label className="field-label">Recipient&apos;s phone number
                  <input type="tel" value={delivery.phone} onChange={(event) => setDelivery({ ...delivery, phone: event.target.value })} autoComplete="shipping tel" placeholder="+1 555 010 1234" maxLength={25} required />
                </label>
                <label className="field-label full-width">Street address
                  <input value={delivery.addressLine1} onChange={(event) => setDelivery({ ...delivery, addressLine1: event.target.value })} autoComplete="shipping address-line1" maxLength={120} required />
                </label>
                <label className="field-label full-width">Apartment, suite, etc. <span>OPTIONAL</span>
                  <input value={delivery.addressLine2} onChange={(event) => setDelivery({ ...delivery, addressLine2: event.target.value })} autoComplete="shipping address-line2" maxLength={100} />
                </label>
                <label className="field-label">City
                  <input value={delivery.city} onChange={(event) => setDelivery({ ...delivery, city: event.target.value })} autoComplete="shipping address-level2" maxLength={60} required />
                </label>
                <label className="field-label">State / region
                  <input value={delivery.region} onChange={(event) => setDelivery({ ...delivery, region: event.target.value })} autoComplete="shipping address-level1" maxLength={60} required />
                </label>
                <label className="field-label">Postal code
                  <input value={delivery.postalCode} onChange={(event) => setDelivery({ ...delivery, postalCode: event.target.value })} autoComplete="shipping postal-code" maxLength={20} required />
                </label>
                <label className="field-label">Country
                  <input value={delivery.country} onChange={(event) => setDelivery({ ...delivery, country: event.target.value })} autoComplete="shipping country-name" maxLength={60} required />
                </label>
              </div>

              <div className="delivery-section-heading gift-attach-heading">
                <span>02</span><b>Add a private video or voice note</b><em>OPTIONAL</em>
              </div>
              {checkoutGift ? (
                <div className="attached-gift">
                  <span className="attached-gift-icon">✓</span>
                  <div><b>{checkoutGift.mediaName}</b><small>QR unlocks {new Date(checkoutGift.unlockAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small></div>
                  <button type="button" onClick={() => setCheckoutGift(null)}>Remove</button>
                </div>
              ) : (
                <button type="button" className="attach-gift-button" onClick={openGiftComposer}>
                  <span className="attach-gift-plus">+</span>
                  <span><b>Add a message for them</b><small>Attach a password-protected video or audio QR</small></span>
                  <span className="attach-gift-arrow">↗</span>
                </button>
              )}

              <div className="checkout-order-total"><span>{cartCount} item{cartCount === 1 ? "" : "s"} · subtotal</span><b>${cartTotal.toFixed(2)}</b></div>
              {checkoutError && <p className="form-error" role="alert">{checkoutError}</p>}
              <button type="submit" className="button button-dark place-order-button">Place order <span>↗</span></button>
              <p className="privacy-note">Your order, recipient details, and attached gift are saved to Mesbo. No payment is collected; payment processing is not connected yet.</p>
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
                  <p>Add a video or voice note to this order, then choose when and how they can open it.</p>
                </div>
                <form className="gift-form" onSubmit={createGift}>
                  <label className="field-label">Their name <span>OPTIONAL</span>
                    <input value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="Who is this little surprise for?" maxLength={70} />
                  </label>
                  <label className="field-label">Your note <span>OPTIONAL</span>
                    <textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="A few words to go with your message..." rows={2} maxLength={240} />
                  </label>
                  <label className="upload-field">
                    <input type="file" accept="video/*,audio/*" onChange={handleMediaChange} />
                    <span className="upload-icon">↑</span>
                    <span><b>{mediaFile ? mediaFile.name : "Choose a video or voice note"}</b><small>MP4, MOV, MP3, M4A · up to 2 MB for this demo</small></span>
                    <span className="upload-action">{mediaFile ? "Change" : "Browse"}</span>
                  </label>
                  <div className="form-pair">
                    <label className="field-label">Unlock date & time
                      <input type="datetime-local" value={unlockAt} min={localDateTimeValue(new Date())} onChange={(event) => setUnlockAt(event.target.value)} required />
                    </label>
                    <label className="field-label">Password
                      <input value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Make it memorable" minLength={4} maxLength={32} required />
                    </label>
                  </div>
                  {formError && <p className="form-error" role="alert">{formError}</p>}
                  <button className="button button-dark form-submit" type="submit">Prepare message <span>↗</span></button>
                  <p className="privacy-note">Your message is saved securely when you place the gift order, not before.</p>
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
                </div>
                <div className="created-actions">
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
