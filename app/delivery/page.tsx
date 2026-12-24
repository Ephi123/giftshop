"use client";

import { FormEvent, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import SiteHeader from "../components/SiteHeader";
import { FieldError, Spinner } from "../components/form";
import { validateOtp } from "../lib/validation";
import DeliveryRouteMap, { directionsLink } from "../components/DeliveryRouteMap";
import DriverLocationSharer from "../components/DriverLocationSharer";
import type { ShopOrder } from "../lib/shop";
import { formatQuantity } from "../lib/units";
import { bookingTime } from "../lib/services";
import MesobLoader from "../components/MesobLoader";
import OrderScanner from "../admin/OrderScanner";
import DriverRides from "./DriverRides";
import type { DriverRide } from "../lib/server/rides";

type ApplicationState = { applied: boolean; active: boolean };
type DeliveryPersonOrder = ShopOrder;

/** Who takes the parcel: with a booked service, the business that keeps it for them. */
const receiver = (order: ShopOrder) => ({
  name: order.service?.businessName ?? order.delivery?.recipientName ?? "",
  phone: order.service?.businessPhone || order.delivery?.phone || "",
});

export default function DeliveryPage() {
  const { data: session, status, update } = useSession();
  const [application, setApplication] = useState<ApplicationState | null>(null);
  const [orders, setOrders] = useState<DeliveryPersonOrder[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [demoCodes, setDemoCodes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyOrder, setBusyOrder] = useState("");
  const [busyAction, setBusyAction] = useState<"accept" | "code" | "confirm" | "">("");
  const [codeErrors, setCodeErrors] = useState<Record<string, string>>({});
  const [codeSentAt, setCodeSentAt] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  // Which orders have their navigation map open (one map per open card).
  const [openMaps, setOpenMaps] = useState<Record<string, false | "card" | "full">>({});
  const [now, setNow] = useState(Date.now());
  const [scannerOpen, setScannerOpen] = useState(false);
  /** Rides to services this driver gives. */
  const [rides, setRides] = useState<DriverRide[]>([]);
  const loadRides = () => fetch("/api/delivery/rides", { cache: "no-store" })
    .then(async (response) => { if (response.ok) setRides(await response.json() as DriverRide[]); })
    .catch(() => undefined);
  useEffect(() => {
    if (status !== "authenticated" || !session?.user?.roles.includes("delivery")) return;
    void loadRides();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void loadRides(); }, 30_000);
    return () => window.clearInterval(timer);
    // loadRides only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, session?.user?.roles]);
  /** The order whose parcel is being scanned to confirm pickup. */
  const [pickupScan, setPickupScan] = useState<ShopOrder | null>(null);
  /** An order to bring up once the list is in: from a scanned parcel QR (?order=…). */
  const [wantedOrder, setWantedOrder] = useState("");

  useEffect(() => {
    setWantedOrder(new URL(window.location.href).searchParams.get("order") || "");
  }, []);

  /** Brings up one delivery: its card on screen and its map open full screen, ready to follow. */
  function showDelivery(order: ShopOrder) {
    setError("");
    if (order.status === "Delivered") {
      setNotice(`${order.orderNumber} is already delivered.`);
      return;
    }
    // A parcel scanned before pickup was confirmed: having it in hand is the confirmation.
    if (!order.deliveryAcceptedAt && window.confirm(`Confirm you received the items for ${order.orderNumber}? It becomes Shipped and Mesob can follow your route.`)) {
      void acceptOrder(order);
    }
    const pinned = typeof order.delivery?.latitude === "number" && typeof order.delivery?.longitude === "number";
    if (pinned) setOpenMaps((current) => ({ ...current, [order.id]: "full" }));
    setNotice(pinned ? "" : `${order.orderNumber} has no map pin. Call the recipient for directions.`);
    window.setTimeout(() => document.getElementById(`delivery-order-${order.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  useEffect(() => {
    if (!wantedOrder || loading) return;
    const order = orders.find((item) => item.id === wantedOrder);
    setWantedOrder("");
    window.history.replaceState(null, "", "/delivery");
    if (order) showDelivery(order);
    else setError("That parcel isn't one of your deliveries. Ask an admin to assign it to you.");
    // showDelivery only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedOrder, loading, orders]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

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
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [session?.user?.id, session?.user?.roles, status]);

  // New assignments show up by themselves: check every 30 s while the page is open.
  useEffect(() => {
    if (status !== "authenticated" || !session?.user?.roles.includes("delivery")) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadOrders().catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
    // loadOrders only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.roles, status]);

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

  async function acceptOrder(order: ShopOrder) {
    setBusyOrder(order.id);
    setBusyAction("accept");
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/delivery/orders/${encodeURIComponent(order.id)}/accept`, { method: "POST" });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "The order couldn't be accepted.";
        throw new Error(message);
      }
      const texted = typeof result === "object" && result !== null && "recipientTexted" in result && result.recipientTexted === true;
      await loadOrders();
      setNotice(texted
        ? `Pickup confirmed: ${order.orderNumber} is shipped. ${order.delivery?.recipientName || "The recipient"} was texted that the gift is on its way, with a link to confirm the location.`
        : `Pickup confirmed: ${order.orderNumber} is shipped and on its way.`);
    } catch (acceptError) {
      setError(acceptError instanceof Error ? acceptError.message : "The order couldn't be accepted.");
    } finally {
      setBusyOrder("");
      setBusyAction("");
    }
  }

  async function sendCode(order: ShopOrder) {
    setBusyOrder(order.id);
    setBusyAction("code");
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
      setCodeSentAt((current) => ({ ...current, [order.id]: Date.now() }));
      setNotice(`A delivery code was texted to ${order.delivery?.recipientName}. Ask them to read it to you.`);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The delivery code could not be sent.");
    } finally {
      setBusyOrder("");
      setBusyAction("");
    }
  }

  async function confirmDelivery(event: FormEvent<HTMLFormElement>, order: ShopOrder) {
    event.preventDefault();
    const codeError = validateOtp(codes[order.id] || "", "recipient's code");
    setCodeErrors((current) => ({ ...current, [order.id]: codeError }));
    if (codeError) {
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    setBusyOrder(order.id);
    setBusyAction("confirm");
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
      const smsFailed = typeof result === "object" && result !== null && "smsFailed" in result && result.smsFailed === true;
      setNotice(`${order.orderNumber} confirmed delivered. The sender and admin were notified${smsFailed ? " in their accounts (SMS could not be sent)" : ""}.`);
    } catch (verifyError) {
      setCodeErrors((current) => ({ ...current, [order.id]: verifyError instanceof Error ? verifyError.message : "Delivery confirmation failed." }));
    } finally {
      setBusyOrder("");
      setBusyAction("");
    }
  }

  if (status === "loading") {
    return <main className="portal-shell"><p className="eyebrow">Loading delivery portal…</p></main>;
  }

  const isCustomer = session?.user?.roles.includes("customer") && session.user.phoneVerified;
  const isDelivery = session?.user?.roles.includes("delivery");
  return (
    <main className="portal-shell">
      <SiteHeader active="delivery" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> Mesob delivery</p>
        <h1>Every gift,<br /><em>arriving with care.</em></h1>
        <p>Accept your assigned deliveries, find the recipient on the map, and confirm arrival with their phone code.</p>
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
          {loading ? (
            <div className="orders-empty"><MesobLoader label="Loading your deliveries…" /></div>
          ) : !application?.active ? (
            <div className="orders-empty"><span>⌛</span><h2>Awaiting approval</h2><p>An administrator needs to activate your delivery account before assigned orders appear.</p></div>
          ) : (() => {
            const active = orders.filter((order) => order.status !== "Delivered");
            const done = orders.filter((order) => order.status === "Delivered");
            const onTheWay = active.filter((order) => order.status === "Shipped" && order.deliveryAcceptedAt).length;
            return (
              <>
                <div className="orders-heading"><div><p className="eyebrow">Your route</p><h2>To deliver <span>{active.length}</span></h2></div>
                  <button type="button" className="button button-dark" onClick={() => setScannerOpen(true)}>📷 Scan a parcel</button></div>
                {pickupScan && (
                  <OrderScanner orders={[pickupScan]} onClose={() => setPickupScan(null)}
                    onFound={(order) => { setPickupScan(null); void acceptOrder(order); }}
                    intro={`Scan the QR on the parcel for ${pickupScan.orderNumber} to confirm you have it.`}
                    missingText={`That QR is for another parcel, not ${pickupScan.orderNumber}.`} />
                )}
                {scannerOpen && (
                  <OrderScanner orders={orders} onClose={() => setScannerOpen(false)} onFound={(order) => { setScannerOpen(false); showDelivery(order); }}
                    intro="Scan the QR on the parcel to see where it goes: the map, the address and the route."
                    missingText="That parcel isn't one of your deliveries. Ask an admin to assign it to you." />
                )}
                <DriverRides rides={rides} onChanged={(message) => { setNotice(message); void loadRides(); }} />
                <DriverLocationSharer active={onTheWay + rides.filter((ride) => ride.status !== "at_service").length} onEvent={(message) => { setNotice(message); void loadOrders().catch(() => undefined); }} />
                {active.length === 0 ? (
                  <div className="orders-empty"><span>✓</span><h3>All caught up.</h3><p>New assignments will appear here when an admin assigns them to you.</p></div>
                ) : (
                  <div className="customer-order-list">
                    {active.map((order) => {
                      const sentAt = codeSentAt[order.id];
                      const cooldown = sentAt ? Math.max(0, 60 - Math.floor((now - sentAt) / 1000)) : 0;
                      const accepted = Boolean(order.deliveryAcceptedAt);
                      const shipped = order.status === "Shipped" && accepted;
                      const busy = busyOrder === order.id;
                      return (
                        <article className="customer-order delivery-card" key={order.id} id={`delivery-order-${order.id}`}>
                          <div className="customer-order-heading">
                            <div><span className="order-number">{order.orderNumber}</span><span className="order-date">{new Date(order.placedAt).toLocaleDateString([], { dateStyle: "medium" })}</span></div>
                            <span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status}</span>
                          </div>
                          {order.delivery && (
                            <div className="customer-delivery-address">
                              <span>{order.service ? "BRING IT TO THE SERVICE" : "RECIPIENT"}</span>
                              <b>{receiver(order).name} · <a href={`tel:${receiver(order).phone}`}>{receiver(order).phone}</a></b>
                              {order.service && <p>For {order.delivery.recipientName}&apos;s booking. It must be there before <b>{bookingTime(order.service.startsAt)}</b>.</p>}
                              <p>{order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}, {order.delivery.city}, {order.delivery.region}{order.delivery.postalCode ? ` ${order.delivery.postalCode}` : ""}, {order.delivery.country}</p>
                              {typeof order.delivery.latitude === "number" && typeof order.delivery.longitude === "number" ? (
                                openMaps[order.id] ? (
                                  <>
                                    <DeliveryRouteMap
                                      destination={{ latitude: order.delivery.latitude, longitude: order.delivery.longitude }}
                                      recipientName={receiver(order).name}
                                      confirmed={Boolean(order.delivery.locationConfirmedAt)}
                                      phone={receiver(order).phone}
                                      address={[order.delivery.addressLine1, order.delivery.addressLine2, order.delivery.city].filter(Boolean).join(", ")}
                                      startFull={openMaps[order.id] === "full"}
                                    />
                                    <button type="button" className="text-button route-map-hide" onClick={() => setOpenMaps((current) => ({ ...current, [order.id]: false }))}>Hide map</button>
                                  </>
                                ) : (
                                  <div className="location-actions">
                                    <button type="button" className="location-button route-navigate" onClick={() => setOpenMaps((current) => ({ ...current, [order.id]: "card" }))}>📍 Map &amp; route</button>
                                    <button type="button" className="location-button" onClick={() => setOpenMaps((current) => ({ ...current, [order.id]: "full" }))}>⛶ Full screen map</button>
                                    <a className="location-button" href={directionsLink({ latitude: order.delivery.latitude, longitude: order.delivery.longitude })} target="_blank" rel="noreferrer">➤ Navigate</a>
                                    {order.delivery.locationConfirmedAt && <span className="route-confirmed-badge">✓ Confirmed by recipient</span>}
                                  </div>
                                )
                              ) : (
                                <p className="route-map-message">No map pin for this address. Call the recipient for directions.</p>
                              )}
                            </div>
                          )}
                          <ul className="delivery-items">
                            {order.items.filter((item) => !item.isService).map((item, index) => <li key={`${item.id}-${index}`}>{formatQuantity(item.quantity, item.unit)} × {item.name}{item.contents && <small className="order-package-contents"> ({item.contents.map((content) => `${formatQuantity(content.quantity, content.unit)} ${content.name}`).join(", ")})</small>}</li>)}
                          </ul>
                          {order.giftId && <p className="gift-card-reminder">♥ This parcel has a <b>gift message QR card</b>. Make sure it&apos;s attached when you hand it over.</p>}
                          {!accepted && (
                            <div className="delivery-accept">
                              <p>New delivery for you. When the items are in your hands, confirm it: the order becomes <b>Shipped</b>, Mesob can follow your route{order.service ? "." : <>, and we&apos;ll text {order.delivery?.recipientName || "the recipient"} that it&apos;s on its way, with a link to confirm the location.</>}</p>
                              <div className="delivery-accept-actions">
                                <button type="button" className="button button-dark" disabled={busy} onClick={() => void acceptOrder(order)}>
                                  {busy && busyAction === "accept" ? <>Confirming… <Spinner /></> : <>I received the items <span>✓</span></>}
                                </button>
                                <button type="button" className="button button-outline" disabled={busy} onClick={() => setPickupScan(order)}>📷 Scan the parcel to confirm</button>
                              </div>
                            </div>
                          )}
                          <ol className="delivery-steps">
                            <li className={sentAt ? "done" : ""}>Hand over the parcel and send the code to {order.service ? `${order.service.businessName}'s` : "the recipient's"} phone.</li>
                            <li>Ask them to read the 6-digit code to you and enter it below.</li>
                          </ol>
                          <div className="delivery-portal-actions">
                            <button type="button" className="button button-outline" disabled={busy || !shipped || cooldown > 0} onClick={() => void sendCode(order)}>
                              {busy && busyAction === "code" ? <>Sending… <Spinner /></> : cooldown > 0 ? `Resend in ${cooldown}s` : sentAt ? "Resend code" : order.service ? "Send code to the service" : "Send code to recipient"}
                            </button>
                            <form className="delivery-confirm-form" onSubmit={(event) => void confirmDelivery(event, order)} noValidate>
                              <label className="field-label">{order.service ? order.service.businessName : "Recipient"}&apos;s 6-digit code
                                <input
                                  className="otp-input"
                                  inputMode="numeric"
                                  autoComplete="one-time-code"
                                  maxLength={6}
                                  value={codes[order.id] || ""}
                                  disabled={!shipped}
                                  aria-invalid={codeErrors[order.id] ? true : undefined}
                                  aria-describedby={codeErrors[order.id] ? `code-${order.id}-error` : undefined}
                                  onChange={(event) => {
                                    const value = event.target.value.replace(/\D/g, "").slice(0, 6);
                                    setCodes((current) => ({ ...current, [order.id]: value }));
                                    if (codeErrors[order.id]) setCodeErrors((current) => ({ ...current, [order.id]: "" }));
                                  }}
                                />
                                <FieldError idPrefix="code" name={`${order.id}`} message={codeErrors[order.id]} />
                              </label>
                              <button type="submit" className="button button-dark" disabled={busy || !shipped}>
                                {busy && busyAction === "confirm" ? <>Confirming… <Spinner /></> : <>Confirm delivered <span>→</span></>}
                              </button>
                            </form>
                          </div>
                          {demoCodes[order.id] && <p className="demo-warning">Test mode: the recipient code is <b>{demoCodes[order.id]}</b>. No SMS was sent.</p>}
                        </article>
                      );
                    })}
                  </div>
                )}
                {done.length > 0 && (
                  <details className="delivered-history">
                    <summary>Delivered by you ({done.length})</summary>
                    <ul>
                      {done.map((order) => <li key={order.id}><b>{order.orderNumber}</b> · {receiver(order).name} · {order.delivery?.city}</li>)}
                    </ul>
                  </details>
                )}
              </>
            );
          })()}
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
      <footer className="portal-footer"><a href="/">← Back to the shop</a><span>Mesob · መሶብ</span></footer>
    </main>
  );
}
