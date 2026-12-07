"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { customerStorageKey } from "../lib/shop";
import type { CustomerAccount, ShopOrder } from "../lib/shop";

const orderStatuses = ["Placed", "Processing", "Shipped", "Delivered"] as const;
type AccountNotification = { id: string; orderId: string; message: string; createdAt: string; readAt: string | null };

export default function AccountPage() {
  const { data: session, status, update } = useSession();
  const googleOAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true";
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [notifications, setNotifications] = useState<AccountNotification[]>([]);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [challengePurpose, setChallengePurpose] = useState<"signup" | "profile" | null>(null);
  const [demoCode, setDemoCode] = useState("");
  const [error, setError] = useState("");
  const [selectedOrder, setSelectedOrder] = useState("");
  const [notice, setNotice] = useState("");
  const customer = useMemo<CustomerAccount | null>(
    () => session?.user?.id && session.user.phoneVerified
      ? {
        id: session.user.id,
        name: session.user.name || "Mesbo customer",
        ...(session.user.email ? { email: session.user.email } : {}),
        ...(session.user.phone ? { phone: session.user.phone } : {}),
        provider: session.user.email ? "google" : "phone",
      }
      : null,
    [session],
  );

  useEffect(() => {
    setSelectedOrder(new URL(window.location.href).searchParams.get("order") || "");
  }, []);

  useEffect(() => {
    if (!customer) {
      setOrders([]);
      setNotifications([]);
      return;
    }
    let active = true;
    void fetch("/api/orders")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Your orders couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The orders response was invalid.");
        if (active) setOrders(result as ShopOrder[]);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Your orders couldn't be loaded.");
      });
    void fetch("/api/notifications")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Your notifications couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The notifications response was invalid.");
        if (active) setNotifications(result as AccountNotification[]);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Your notifications couldn't be loaded.");
      });
    return () => { active = false; };
  }, [customer?.id]);

  useEffect(() => {
    if (!session?.user?.id || session.user.phoneVerified) return;
    if (session.user.name) setName(session.user.name);
    const pending = window.sessionStorage.getItem("mesbo-google-signup");
    if (!pending) return;
    try {
      const details: unknown = JSON.parse(pending);
      if (typeof details === "object" && details !== null) {
        const values = details as Record<string, unknown>;
        if (typeof values.name === "string") setName(values.name);
        if (typeof values.phone === "string") setPhone(values.phone);
      }
      window.sessionStorage.removeItem("mesbo-google-signup");
    } catch {
      window.sessionStorage.removeItem("mesbo-google-signup");
    }
  }, [session]);

  useEffect(() => {
    if (status === "loading") return;
    if (!customer) {
      window.localStorage.removeItem(customerStorageKey);
      return;
    }
    try {
      window.localStorage.setItem(customerStorageKey, JSON.stringify(customer));
    } catch {
      setError("Your verified account couldn't be synchronized with this browser.");
    }
  }, [customer, status]);

  const customerOrders = useMemo(
    () =>
      orders
        .filter((order) => customer && order.customer.id === customer.id)
        .sort((a, b) => {
          if (a.id === selectedOrder) return -1;
          if (b.id === selectedOrder) return 1;
          return Date.parse(b.placedAt) - Date.parse(a.placedAt);
        }),
    [customer, orders, selectedOrder],
  );

  async function sendPhoneCode(purpose: "signup" | "profile") {
    if (!name.trim() || !phone.trim()) {
      setError("Enter your full name and phone number first.");
      return;
    }
    try {
      const response = await fetch("/api/phone/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone: phone.trim(), purpose }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "We couldn't send a verification code.";
        throw new Error(message);
      }
      const responseData = result as { demoCode?: string };
      setDemoCode(responseData.demoCode || "");
      setChallengePurpose(purpose);
      setCodeSent(true);
      setError("");
      setNotice("");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "We couldn't send a verification code.");
    }
  }

  async function signInWithGoogle() {
    if (!name.trim() || !phone.trim()) {
      setError("Enter your full name and phone number before continuing with Google.");
      return;
    }
    window.sessionStorage.setItem(
      "mesbo-google-signup",
      JSON.stringify({ name: name.trim(), phone: phone.trim() }),
    );
    await signIn("google", { callbackUrl: window.location.href });
  }

  function requestPhoneCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendPhoneCode(session?.user?.id ? "profile" : "signup");
  }

  async function verifyPhoneCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (challengePurpose === "profile") {
      try {
        const response = await fetch("/api/account/phone/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), phone: phone.trim(), code }),
        });
        const result: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string"
              ? result.error
              : "That code is invalid or expired.";
          throw new Error(message);
        }
        const refreshed = await update();
        const authenticatedUser = refreshed?.user;
        if (!authenticatedUser?.id || !authenticatedUser.phoneVerified) {
          throw new Error("Your phone verification couldn't be confirmed.");
        }
        window.localStorage.setItem(
          customerStorageKey,
          JSON.stringify({
            id: authenticatedUser.id,
            name: authenticatedUser.name || "Mesbo customer",
            ...(authenticatedUser.email ? { email: authenticatedUser.email } : {}),
            ...(authenticatedUser.phone ? { phone: authenticatedUser.phone } : {}),
            provider: authenticatedUser.email ? "google" : "phone",
          } satisfies CustomerAccount),
        );
        setCodeSent(false);
        setCode("");
        setDemoCode("");
        setNotice("Your phone number is verified. You can now shop and place an order.");
        const returnTo = new URL(window.location.href).searchParams.get("return");
        if (returnTo === "checkout") window.location.href = "/?checkout=1";
        else if (returnTo === "/delivery") window.location.href = "/delivery";
        else if (returnTo && /^\/gift\/[\w-]+$/.test(returnTo)) window.location.href = returnTo;
      } catch (verifyError) {
        setError(verifyError instanceof Error ? verifyError.message : "We couldn't verify that phone number.");
      }
      return;
    }
    const result = await signIn("phone-otp", {
      phone,
      code,
      name,
      redirect: false,
    });
    if (result?.error) {
      setError("That code is invalid or expired. Request a new code and try again.");
      return;
    }
    const refreshed = await update();
    const authenticatedUser = refreshed?.user;
    if (!authenticatedUser?.id || !authenticatedUser.phoneVerified) {
      setError("Your phone verification couldn't be confirmed.");
      return;
    }
    window.localStorage.setItem(
      customerStorageKey,
      JSON.stringify({
        id: authenticatedUser.id,
        name: authenticatedUser.name || "Mesbo customer",
        ...(authenticatedUser.email ? { email: authenticatedUser.email } : {}),
        ...(authenticatedUser.phone ? { phone: authenticatedUser.phone } : {}),
        provider: authenticatedUser.email ? "google" : "phone",
      } satisfies CustomerAccount),
    );
    const returnTo = new URL(window.location.href).searchParams.get("return");
    if (returnTo === "checkout") window.location.href = "/?checkout=1";
    else if (returnTo === "/delivery") window.location.href = "/delivery";
    else if (returnTo && /^\/gift\/[\w-]+$/.test(returnTo)) window.location.href = returnTo;
  }

  async function handleSignOut() {
    await signOut({ redirect: false });
    window.localStorage.removeItem(customerStorageKey);
    setCodeSent(false);
    setCode("");
    setChallengePurpose(null);
  }

  async function markNotificationRead(notification: AccountNotification) {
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

  if (status === "loading") {
    return <main className="portal-shell"><p className="eyebrow">Loading your account…</p></main>;
  }

  return (
    <main className="portal-shell">
      <header className="portal-header">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <nav className="portal-nav">
          <a href="/">Shop</a>
          <a href="/admin">Admin</a>
        </nav>
      </header>
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> Your little corner</p>
        <h1>{customer ? `Hello, ${customer.name.split(" ")[0]}.` : "A little account,"}<br /><em>{customer ? "your orders." : "a lot of lovely."}</em></h1>
        <p>Create an account with your name and verified phone number before placing an order.</p>
      </section>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      {!customer ? (
        <section className="signin-card">
          <p className="eyebrow">{session?.user?.id ? "Finish setting up your account" : "Sign in or create an account"}</p>
          <h2>{session?.user?.id ? "Verify your phone." : "Let's make it personal."}</h2>
          {!codeSent ? (
            <>
              <form className="phone-signin-form" onSubmit={requestPhoneCode}>
                <label className="field-label">Your full name
                  <input value={name} onChange={(event) => setName(event.target.value)} placeholder="How should we say hello?" maxLength={70} autoComplete="name" required />
                </label>
                <label className="field-label">Phone number
                  <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+251 912 345 678" autoComplete="tel" required />
                </label>
                <button type="submit" className="button button-dark">Send phone code <span>→</span></button>
              </form>
              {!session?.user?.id && googleOAuthEnabled && (
                <>
                  <div className="signin-divider"><span>or sign up with Google</span></div>
                  <button type="button" className="google-demo-button" onClick={() => void signInWithGoogle()}>
                    <span className="google-mark">G</span> Continue with Google
                  </button>
                </>
              )}
            </>
          ) : (
            <form className="phone-signin-form" onSubmit={verifyPhoneCode}>
              <p className="demo-code-note">
                {demoCode
                  ? <>Local mock mode: use code <b>{demoCode}</b>. No SMS was sent.</>
                  : <>A verification code was sent to <b>{phone}</b>. It expires in 10 minutes.</>}
              </p>
              <label className="field-label">6-digit code
                <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="••••••" minLength={6} maxLength={6} pattern="[0-9]{6}" required />
              </label>
              <button type="submit" className="button button-dark">Verify phone <span>→</span></button>
              <button type="button" className="text-button edit-phone" onClick={() => { setCodeSent(false); setCode(""); setDemoCode(""); }}>Use a different number</button>
            </form>
          )}
          <p className="demo-warning">
            {googleOAuthEnabled
              ? "Phone sign-up uses the local SMS mock. Google sign-in requires OAuth credentials in the server configuration."
              : "Phone sign-up is available using local mock codes. Google sign-in appears after OAuth credentials are configured."}
          </p>
        </section>
      ) : (
        <section className="account-content">
          <div className="account-summary">
            <div>
              <p className="eyebrow">Signed in with {customer.provider === "google" ? "Google" : "verified phone"}</p>
              <h2>{customer.email || customer.phone}</h2>
              <p>{customer.name} · {customer.phone}</p>
            </div>
            <button type="button" className="button button-outline" onClick={() => void handleSignOut()}>Sign out</button>
          </div>
          <div className="orders-heading">
            <div><p className="eyebrow">The happy anticipation</p><h2>Your orders <span>{customerOrders.length}</span></h2></div>
            <a className="text-button" href="/">Find another gift <span>→</span></a>
          </div>
          {notifications.length > 0 && (
            <section className="account-notifications" aria-label="Delivery notifications">
              <p className="eyebrow">Delivery updates</p>
              {notifications.map((notification) => (
                <article className={`account-notification${notification.readAt ? " read" : ""}`} key={notification.id}>
                  <p>{notification.message}</p>
                  <span>{new Date(notification.createdAt).toLocaleString()}</span>
                  {!notification.readAt && <button type="button" onClick={() => void markNotificationRead(notification)}>Mark read</button>}
                </article>
              ))}
            </section>
          )}
          {customerOrders.length === 0 ? (
            <div className="orders-empty"><span>♡</span><h3>No orders just yet.</h3><p>Your gifts and delivery updates will find a home here.</p><a className="button button-dark" href="/">Browse the shop <span>↗</span></a></div>
          ) : (
            <div className="customer-order-list">
              {customerOrders.map((order) => (
                <article className={`customer-order${selectedOrder === order.id ? " selected" : ""}`} key={order.id}>
                  <div className="customer-order-heading">
                    <div><span className="order-number">{order.orderNumber}</span><span className="order-date">{new Date(order.placedAt).toLocaleDateString([], { dateStyle: "long" })}</span></div>
                    <span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status}</span>
                  </div>
                  <div className="customer-order-products">
                    {order.items.map((item, index) => (
                      <div className="customer-order-item" key={`${order.id}-${item.id}-${index}`}>
                        <img src={item.image} alt="" />
                        <span>{item.name} <small>× {item.quantity}</small>{item.options && Object.entries(item.options).map(([name, value]) => <small className="order-option" key={name}>{name}: {value}</small>)}</span>
                        <b>${(item.price * item.quantity).toFixed(2)}</b>
                      </div>
                    ))}
                  </div>
                  <div className="delivery-progress" aria-label={`Delivery status: ${order.status}`}>
                    {orderStatuses.map((status, index) => {
                      const currentIndex = orderStatuses.indexOf(order.status);
                      return (
                        <div className={`delivery-step${index <= currentIndex ? " complete" : ""}`} key={status}>
                          <span className="delivery-dot">{index < currentIndex ? "✓" : index + 1}</span>
                          <span>{status}</span>
                        </div>
                      );
                    })}
                  </div>
                  {order.delivery && (
                    <div className="customer-delivery-address">
                      <span>DELIVERING TO</span>
                      <b>{order.delivery.recipientName} · {order.delivery.phone}</b>
                      <p>{order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}, {order.delivery.city}, {order.delivery.region} {order.delivery.postalCode}, {order.delivery.country}</p>
                    </div>
                  )}
                  {order.trackingNumber && <p className="tracking-info">Carrier tracking: <b>{order.trackingNumber}</b></p>}
                  <div className="customer-order-total"><span>Order total</span><b>${order.items.reduce((sum, item) => sum + item.price * item.quantity, 0).toFixed(2)}</b></div>
                </article>
              ))}
            </div>
          )}
          <p className="demo-warning">Your verified account, orders, and delivery progress are stored in PostgreSQL.</p>
        </section>
      )}
      <footer className="portal-footer"><a href="/">← Back to the shop</a><a href="/delivery">Delivery person portal</a></footer>
    </main>
  );
}
