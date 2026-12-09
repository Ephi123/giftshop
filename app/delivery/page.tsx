"use client";

import { FormEvent, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import ProfileMenu from "../components/ProfileMenu";
import type { ShopOrder } from "../lib/shop";

type ApplicationState = { applied: boolean; active: boolean };
type DeliveryPersonOrder = ShopOrder;

export default function DeliveryPage() {
  const { data: session, status, update } = useSession();
  const [application, setApplication] = useState<ApplicationState | null>(null);
  const [orders, setOrders] = useState<DeliveryPersonOrder[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [demoCodes, setDemoCodes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyOrder, setBusyOrder] = useState("");

  async function loadApplication() {
    const response = await fetch("/api/delivery/application");
    const result: unknown = await response.json();
    if (!response.ok) throw new Error("Your delivery application could not be loaded.");
    if (
      typeof result !== "object" || result === null ||
      !("applied" in result) || typeof result.applied !== "boolean" ||
      !("active" in result) || typeof result.active !== "boolean"
    ) throw new Error("The delivery application response was invalid.");
    setApplication({ applied: result.applied, active: result.active });
  }

  async function loadOrders() {
    const response = await fetch("/api/orders");
    const result: unknown = await response.json();
    if (!response.ok) throw new Error("Assigned deliveries could not be loaded.");
    if (!Array.isArray(result)) throw new Error("The delivery list response was invalid.");
    setOrders(result as ShopOrder[]);
  }

  useEffect(() => {
    if (status !== "authenticated" || !session?.user?.id) return;
    let active = true;
    void Promise.all([
      fetch("/api/delivery/application").then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Your delivery application could not be loaded.");
        if (typeof result !== "object" || result === null ||
            !("applied" in result) || typeof result.applied !== "boolean" ||
            !("active" in result) || typeof result.active !== "boolean") {
          throw new Error("The delivery application response was invalid.");
        }
        if (active) setApplication({ applied: result.applied, active: result.active });
      }),
      ...(session.user.roles.includes("delivery")
        ? [fetch("/api/orders").then(async (response) => {
          const result: unknown = await response.json();
          if (!response.ok) throw new Error("Assigned deliveries could not be loaded.");
          if (!Array.isArray(result)) throw new Error("The delivery list response was invalid.");
          if (active) setOrders(result as ShopOrder[]);
        })]
        : []),
    ]).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "The delivery portal could not be loaded.");
    });
    return () => { active = false; };
  }, [session?.user?.id, session?.user?.roles, status]);

  async function applyForDelivery() {
    setError("");
    try {
      const response = await fetch("/api/delivery/application", { method: "POST" });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "Your application could not be submitted.";
        throw new Error(message);
      }
      await update();
      await loadApplication();
      setNotice("Application submitted. An administrator must approve your delivery account.");
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : "Your application could not be submitted.");
    }
  }

  async function sendCode(order: ShopOrder) {
    setBusyOrder(order.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/delivery/orders/${encodeURIComponent(order.id)}/code`, { method: "POST" });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "The delivery code could not be sent.";
        throw new Error(message);
      }
      const codeResult = result as { demoCode?: string };
      setDemoCodes((current) => ({ ...current, [order.id]: codeResult.demoCode || "" }));
      setNotice(`A delivery confirmation code was sent to ${order.delivery?.recipientName}.`);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The delivery code could not be sent.");
    } finally {
      setBusyOrder("");
    }
  }

  async function confirmDelivery(event: FormEvent<HTMLFormElement>, order: ShopOrder) {
    event.preventDefault();
    setBusyOrder(order.id);
    setError("");
    try {
      const response = await fetch(`/api/delivery/orders/${encodeURIComponent(order.id)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codes[order.id] || "" }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "Delivery confirmation failed.";
        throw new Error(message);
      }
      await loadOrders();
      setCodes((current) => ({ ...current, [order.id]: "" }));
      setDemoCodes((current) => ({ ...current, [order.id]: "" }));
      setNotice(`${order.orderNumber} was confirmed delivered. The sender and admin have been notified.`);
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "Delivery confirmation failed.");
    } finally {
      setBusyOrder("");
    }
  }

  if (status === "loading") {
    return <main className="portal-shell"><p className="eyebrow">Loading delivery portal…</p></main>;
  }

  const isCustomer = session?.user?.roles.includes("customer") && session.user.phoneVerified;
  const isDelivery = session?.user?.roles.includes("delivery");
  return (
    <main className="portal-shell">
      <header className="portal-header">
        <a className="wordmark" href="/"><span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span></a>
        <nav className="portal-nav"><a href="/">Shop</a><ProfileMenu /></nav>
      </header>
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> Mesbo delivery</p>
        <h1>Every gift,<br /><em>arriving with care.</em></h1>
        <p>View your assigned deliveries and confirm arrival with the recipient&apos;s phone code.</p>
      </section>
      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {!session?.user?.id ? (
        <section className="signin-card">
          <h2>Sign in before applying.</h2>
          <p>Delivery people need an account with a verified phone number.</p>
          <a className="button button-dark" href="/account?return=/delivery">Sign in or create account <span>↗</span></a>
        </section>
      ) : !session.user.phoneVerified ? (
        <section className="signin-card">
          <h2>Verify your phone first.</h2>
          <p>A verified phone is required for delivery updates and secure sign-in.</p>
          <a className="button button-dark" href="/account?return=/delivery">Verify phone <span>↗</span></a>
        </section>
      ) : isDelivery ? (
        <section className="account-content">
          {!application?.active ? (
            <div className="orders-empty"><h2>Application awaiting approval</h2><p>An administrator needs to activate your delivery account before assigned orders appear.</p></div>
          ) : orders.length === 0 ? (
            <div className="orders-empty"><h2>No assigned deliveries</h2><p>New assignments will appear here.</p></div>
          ) : (
            <div className="customer-order-list">
              {orders.filter((order) => order.status !== "Delivered").map((order) => (
                <article className="customer-order" key={order.id}>
                  <div className="customer-order-heading"><div><span className="order-number">{order.orderNumber}</span><span className="order-date">{order.status}</span></div></div>
                  {order.delivery && <div className="customer-delivery-address"><span>RECIPIENT</span><b>{order.delivery.recipientName} · {order.delivery.phone}</b><p>{order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}, {order.delivery.city}, {order.delivery.region} {order.delivery.postalCode}, {order.delivery.country}</p></div>}
                  {order.status !== "Shipped" && <p className="delivery-complete-note">This order is not marked shipped yet. Confirmation becomes available after dispatch.</p>}
                  <div className="delivery-portal-actions">
                    <button type="button" className="button button-outline" disabled={busyOrder === order.id || order.status !== "Shipped"} onClick={() => void sendCode(order)}>
                      {busyOrder === order.id ? "Sending…" : "Send recipient code"}
                    </button>
                    <form className="delivery-confirm-form" onSubmit={(event) => void confirmDelivery(event, order)}>
                      <label className="field-label">Recipient&apos;s 6-digit code
                        <input inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} value={codes[order.id] || ""} onChange={(event) => setCodes((current) => ({ ...current, [order.id]: event.target.value }))} required />
                      </label>
                      <button type="submit" className="button button-dark" disabled={busyOrder === order.id || order.status !== "Shipped"}>Confirm delivered <span>→</span></button>
                    </form>
                  </div>
                  {demoCodes[order.id] && <p className="demo-warning">SMS mock mode: recipient code is <b>{demoCodes[order.id]}</b>. No SMS was sent.</p>}
                </article>
              ))}
            </div>
          )}
        </section>
      ) : isCustomer ? (
        <section className="signin-card">
          <h2>{application?.applied ? "Application submitted." : "Join our delivery team."}</h2>
          <p>{application?.applied ? "An administrator must approve your verified account before you can receive delivery assignments." : "Apply using your verified account phone number. Admin approval is required before accessing delivery assignments."}</p>
          {!application?.applied && <button type="button" className="button button-dark" onClick={() => void applyForDelivery()}>Apply for delivery access <span>→</span></button>}
        </section>
      ) : (
        <section className="signin-card"><h2>Customer account required.</h2><p>Sign up with Google or your phone, then verify the phone number before applying.</p><a className="button button-dark" href="/account?return=/delivery">Go to account <span>↗</span></a></section>
      )}
      <footer className="portal-footer"><a href="/">← Back to the shop</a><span>Mesbo · መስቦ</span></footer>
    </main>
  );
}
