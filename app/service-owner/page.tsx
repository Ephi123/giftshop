"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { usePreferences } from "../components/Preferences";
import { Stars, RatingMark } from "../components/ServiceRating";
import SiteHeader from "../components/SiteHeader";
import { readApiError } from "../components/form";
import { bookingTime, clockLabel, type OwnerBooking, type OwnerService } from "../lib/services";
import { salePrice } from "../lib/holidaySale";
import { formatPrice } from "../lib/shop";
import { formatQuantity } from "../lib/units";
import PapersView, { papersMessage } from "../components/PapersView";
import SellerPageForm from "../components/SellerPageForm";
import MoneyView, { type Money } from "../components/MoneyView";
import OwnerCodes from "../components/OwnerCodes";
import { AgreeToPolicy, PolicyAgreed, type Policy } from "../components/SellerPolicy";
import { type OwnerDocuments } from "../lib/trust";
import OwnerSaleForm from "../components/OwnerSaleForm";
import type { OwnerSaleState } from "../lib/ownSale";
import ServiceForm from "./ServiceForm";
import { notificationLink, notificationPlace } from "../lib/notificationLinks";
import MesobLoader from "../components/MesobLoader";

// The service owner's dashboard: their bookings, their services and packages, their sale, and
// their papers (business licence and national ID), which Mesob checks before they can add services.

type Dashboard = { businessName: string; serviceType: string; services: OwnerService[]; offer: OwnerSaleState };
type Notice = { id: string; message: string; eventType?: string; orderId?: string | null; forRole?: string | null; createdAt: string; readAt: string | null };
type Tab = "bookings" | "services" | "page" | "sale" | "codes" | "money" | "papers";
const tabs: readonly Tab[] = ["bookings", "services", "page", "sale", "codes", "money", "papers"];

async function load<T>(address: string, fallback: string): Promise<T> {
  const response = await fetch(address, { cache: "no-store" });
  if (!response.ok) throw new Error(await readApiError(response, fallback));
  return await response.json() as T;
}

export default function ServiceOwnerPage() {
  const { data: session, status } = useSession();
  const { t, lang } = usePreferences();
  const isOwner = Boolean(session?.user?.roles.includes("service_owner"));
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [bookings, setBookings] = useState<OwnerBooking[]>([]);
  const [news, setNews] = useState<Notice[]>([]);
  const [papers, setPapers] = useState<OwnerDocuments | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [tab, setTab] = useState<Tab>("bookings");
  // Arriving from a notification (?tab=…): open that tab.
  useEffect(() => {
    const asked = new URL(window.location.href).searchParams.get("tab") as Tab | null;
    if (asked && tabs.includes(asked)) setTab(asked);
  }, []);
  const [form, setForm] = useState<{ editing: OwnerService | null; isPackage: boolean } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const [nextDashboard, nextBookings, nextPapers, nextPolicy, nextMoney, notifications] = await Promise.all([
      load<Dashboard>("/api/service-owner/services", "Your services could not be loaded."),
      load<OwnerBooking[]>("/api/service-owner/bookings", "Your bookings could not be loaded."),
      load<OwnerDocuments>("/api/service-owner/documents", "Your papers could not be loaded."),
      load<Policy>("/api/service-owner/policy", "Mesob's seller policy could not be loaded."),
      load<Money>("/api/service-owner/withdrawals", "Your balance could not be loaded."),
      load<Notice[]>("/api/notifications", "Notifications could not be loaded."),
    ]);
    setDashboard(nextDashboard);
    setBookings(nextBookings);
    setPapers(nextPapers);
    setPolicy(nextPolicy);
    setMoney(nextMoney);
    setNews(notifications.filter((item) => !item.readAt));
  }, []);

  useEffect(() => {
    if (!isOwner) return;
    const show = () => refresh().then(() => setError("")).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Your services could not be loaded."));
    void show();
    // New bookings appear by themselves.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void show(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [isOwner, refresh]);

  // A new owner starts with their papers, then a service.
  const papersMissing = papers !== null && papers.status === "missing";
  const nothingYet = dashboard !== null && dashboard.services.length === 0 && bookings.length === 0;
  useEffect(() => { if (papersMissing) setTab("papers"); else if (nothingYet) setTab("services"); }, [papersMissing, nothingYet]);

  async function markRead(item: Notice) {
    const response = await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id }) });
    if (!response.ok) return;
    setNews((current) => current.filter((other) => other.id !== item.id));
    window.dispatchEvent(new Event("mesbo:notifications-changed"));
  }

  /** Opens what a notification is about: its tab here, or the page it belongs to. */
  function openNotice(item: Notice) {
    void markRead(item);
    const link = notificationLink(item, notificationPlace(item, session?.user?.roles || []));
    const target = new URL(link, window.location.href);
    if (target.pathname !== window.location.pathname) {
      window.location.assign(link);
      return;
    }
    const asked = target.searchParams.get("tab") as Tab | null;
    if (asked && tabs.includes(asked)) setTab(asked);
    setNotice("");
  }

  async function remove(service: OwnerService) {
    if (!window.confirm(t("Delete {name}? Bookings you already have stay.", { name: service.name }))) return;
    setError("");
    const response = await fetch(`/api/service-owner/services/${service.id}`, { method: "DELETE" });
    if (!response.ok) return setError(await readApiError(response, "The service could not be deleted."));
    setNotice(t("{name} is deleted.", { name: service.name }));
    await refresh().catch(() => undefined);
  }

  const openForm = (editing: OwnerService | null, isPackage: boolean) => {
    setNotice("");
    setForm({ editing, isPackage });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (status === "loading") return <main className="portal-shell page-loading"><MesobLoader page /></main>;
  const waiting = bookings.filter((booking) => booking.status === "booked").reverse();
  const done = bookings.filter((booking) => booking.status === "done");
  const services = dashboard?.services || [];
  const singles = services.filter((service) => !service.includes.length);

  return (
    <main className="portal-shell">
      <SiteHeader active="service-owner" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {dashboard ? t(dashboard.serviceType) : t("For service owners")}</p>
        <h1>{dashboard ? dashboard.businessName : t("My services")}</h1>
        <p>{t("Your bookings, services and packages in one place.")}</p>
      </section>
      {error && <p className="portal-error" role="alert">{t(error)}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      {!isOwner ? (
        <section className="signin-card">
          {session?.user?.mustChangePassword ? (
            <>
              <h2>{t("Choose your own password first.")}</h2>
              <p>{t("You're using the temporary password from Mesob. Change it, then your dashboard opens.")}</p>
              <a className="button button-dark" href="/account/security">{t("Change password")} <span>→</span></a>
            </>
          ) : (
            <>
              <h2>{t("This page is for service owners.")}</h2>
              <p>{t("Sign in with the account Mesob made for you. No account yet? Contact Mesob.")}</p>
              {!session?.user?.id && <a className="button button-dark" href="/account?return=/service-owner">{t("Sign in")} <span>→</span></a>}
            </>
          )}
        </section>
      ) : dashboard === null || policy === null ? (
        !error && <div className="orders-empty"><MesobLoader /></div>
      ) : policy.agreedVersion !== policy.version ? (
        <section className="account-content">
          <AgreeToPolicy address="/api/service-owner/policy" again={Boolean(policy.agreedVersion)} onAgreed={() => { setTab("papers"); void refresh().catch(() => undefined); }} />
        </section>
      ) : form ? (
        <section className="account-content">
          <ServiceForm
            key={form.editing?.id || "new"}
            editing={form.editing}
            isPackage={form.isPackage}
            services={services}
            onCancel={() => setForm(null)}
            onSaved={() => { setForm(null); setTab("services"); setNotice(t("Saved. Mesob checks changes before customers see them.")); void refresh().catch(() => undefined); }}
          />
        </section>
      ) : (
        <section className="account-content">
          {news.length > 0 && (
            <section className="account-notifications" aria-label={t("Notifications")}>
              {news.slice(0, 6).map((item) => (
                <article className="account-notification clickable" key={item.id}
                  role="link" tabIndex={0} onClick={() => openNotice(item)}
                  onKeyDown={(event) => { if (event.key === "Enter") openNotice(item); }}>
                  <span className="notification-icon" aria-hidden="true">🔔</span>
                  <p>{t(item.message)}</p><span>{new Date(item.createdAt).toLocaleString(lang === "am" ? "am-ET" : [])}</span>
                  <button type="button" onClick={(event) => { event.stopPropagation(); void markRead(item); }}>{t("Mark read")}</button>
                </article>
              ))}
            </section>
          )}
          {papers && papers.status !== "approved" && tab !== "papers" && (
            <div className={`shop-papers-banner state-${papers.status}`}>
              <p>{papersMessage(papers, t, "service")}</p>
              {papers.status !== "waiting" && <button type="button" className="button button-dark" onClick={() => setTab("papers")}>{t("Send my papers")} <span>→</span></button>}
            </div>
          )}
          <div className="order-filter" role="group" aria-label={t("My services")}>
            <button type="button" className={tab === "bookings" ? "selected" : ""} aria-pressed={tab === "bookings"} onClick={() => setTab("bookings")}>{t("Bookings")} <span>{waiting.length}</span></button>
            <button type="button" className={tab === "services" ? "selected" : ""} aria-pressed={tab === "services"} onClick={() => setTab("services")}>{t("Services & packages")} <span>{services.length}</span></button>
            <button type="button" className={tab === "page" ? "selected" : ""} aria-pressed={tab === "page"} onClick={() => { setNotice(""); setTab("page"); }}>{t("My page")}</button>
            <button type="button" className={tab === "sale" ? "selected" : ""} aria-pressed={tab === "sale"} onClick={() => { setNotice(""); setTab("sale"); }}>{t("Sale")}</button>
            <button type="button" className={tab === "codes" ? "selected" : ""} aria-pressed={tab === "codes"} onClick={() => { setNotice(""); setTab("codes"); }}>{t("Dealers & promo codes")}</button>
            {money && <button type="button" className={tab === "money" ? "selected" : ""} aria-pressed={tab === "money"} onClick={() => { setNotice(""); setTab("money"); }}>{t("Money")} <span>{formatPrice(money.balance.balance)}</span></button>}
            {papers && <button type="button" className={tab === "papers" ? "selected" : ""} aria-pressed={tab === "papers"} onClick={() => { setNotice(""); setTab("papers"); }}>{t("Papers")} <span>{papers.status === "approved" ? "✓" : papers.status === "waiting" ? "⏳" : "!"}</span></button>}
          </div>

          {tab === "codes" ? (
            <OwnerCodes kind="service" />
          ) : tab === "page" ? (
            <SellerPageForm kind="service" open={papers?.status === "approved"} />
          ) : tab === "money" && money ? (
            <MoneyView money={money} kind="service" onDone={(message) => { setNotice(message); void refresh().catch(() => undefined); }} />
          ) : tab === "papers" && papers ? (
            <>
              <PapersView papers={papers} kind="service" onSaved={(next, message) => { setPapers(next); setNotice(message); }} />
              {policy && <PolicyAgreed policy={policy} />}
            </>
          ) : tab === "sale" ? (
            <OwnerSaleForm
              key={JSON.stringify(dashboard.offer)}
              kind="service"
              offer={dashboard.offer}
              items={services.map((service) => ({ id: service.id, name: service.name, price: service.price, ...(service.includes.length ? { mark: "🎁" } : {}) }))}
              onSaved={(message) => { setNotice(message); void refresh().catch(() => undefined); }}
            />
          ) : tab === "bookings" ? (
            <>
              {waiting.length === 0
                ? <div className="orders-empty"><span>📅</span><h3>{t("No bookings waiting.")}</h3><p>{t("New bookings show here by themselves, and we text you.")}</p></div>
                : <div className="customer-order-list">{waiting.map((booking) => (
                  <BookingCard key={booking.id} booking={booking} onDone={(message) => { setNotice(message); void refresh().catch(() => undefined); }} />
                ))}</div>}
              {done.length > 0 && (
                <details className="delivered-history">
                  <summary>{t("Finished ({count})", { count: done.length })}</summary>
                  <ul>{done.map((booking) => <li key={booking.id}><b>{booking.serviceName}</b> · {booking.recipientName} · {bookingTime(booking.startsAt, lang)} · {formatPrice(booking.price)}{booking.stars !== null && <p><Stars count={booking.stars} /> {booking.review}</p>}</li>)}</ul>
                </details>
              )}
            </>
          ) : (
            <>
              <div className="service-add">
                <button type="button" className="button button-dark" disabled={papers?.status !== "approved"} onClick={() => openForm(null, false)}>{t("Add a service")} <span>+</span></button>
                <button type="button" className="button button-outline" onClick={() => openForm(null, true)} disabled={singles.length < 2 || papers?.status !== "approved"}>{t("Make a package")} <span>🎁</span></button>
                {papers?.status !== "approved" ? <small>{t("You can add services once Mesob checks your papers.")}</small> : singles.length < 2 && <small>{t("Add at least two services, then you can sell them together as a package.")}</small>}
              </div>
              <div className="owner-services">
                {services.map((service) => (
                  <article key={service.id}>
                    <img src={service.images[0]} alt="" loading="lazy" />
                    <div>
                      <h3>{service.includes.length > 0 && "🎁 "}{service.name}</h3>
                      <p>{t("You get")} <b>{formatPrice(service.salePercent ? salePrice(service.price, service.salePercent) : service.price)}</b>{service.salePercent && <> <s>{formatPrice(service.price)}</s> <span className="sale-badge">{t("{percent}% off", { percent: service.salePercent })}</span></>} · {service.region}, {service.city} · {clockLabel(service.openFrom, lang)} – {clockLabel(service.openTo, lang)}</p>
                      <RatingMark rating={service.rating} />
                      {service.includes.length > 0 && <p>{service.includes.map((part) => part.name).join(" + ")}</p>}
                      <small className={service.hiddenByAdmin || !service.isActive || service.review !== "approved" || papers?.status !== "approved" ? "off" : "on"}>
                        {service.review === "waiting" ? `⏳ ${t("Waiting for Mesob's approval")}`
                          : service.review === "not-approved" ? `✗ ${t("Not approved: {reason}", { reason: service.reviewNote || "" })}`
                          : service.hiddenByAdmin ? t("Hidden by Mesob")
                          : papers?.status !== "approved" ? `⏳ ${t("Approved: customers can book it once Mesob checks your papers")}`
                          : service.isActive ? t("Customers can book it") : t("Not shown to customers")}
                      </small>
                    </div>
                    <span className="owner-service-actions">
                      <button type="button" className="button button-outline" onClick={() => openForm(service, service.includes.length > 0)}>{t("Edit")}</button>
                      <button type="button" className="text-button" onClick={() => void remove(service)}>{t("Delete")}</button>
                    </span>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      )}
      <footer className="portal-footer"><a href="/">← {t("Back to the shop")}</a><span>Mesob · መሶብ</span></footer>
    </main>
  );
}

/** A booking that is still to come; their service code finishes it. */
function BookingCard({ booking, onDone }: { booking: OwnerBooking; onDone: (message: string) => void }) {
  const { t, lang } = usePreferences();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const firstName = booking.recipientName.split(" ")[0];

  async function finish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/service-owner/bookings/${booking.id}/done`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The booking could not be saved. Please try again."));
      onDone(t("Finished. {name} can now open the message with the QR card.", { name: firstName }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The booking could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="customer-order booking-card">
      <div className="customer-order-heading">
        <div><h3>{booking.includes.length > 0 && "🎁 "}{booking.serviceName}</h3><span className="order-date">{booking.orderNumber} · {formatPrice(booking.price)}</span></div>
        <b className="booking-when">📅 {bookingTime(booking.startsAt, lang)}</b>
      </div>
      {booking.includes.length > 0 && <p className="booking-includes">{booking.includes.join(" + ")}</p>}
      <p className="booking-person"><b>{booking.recipientName}</b> · <a href={`tel:${booking.recipientPhone}`}>{booking.recipientPhone}</a>{!booking.forSelf && <small>{t("A gift from {name}", { name: booking.customerName })}</small>}</p>
      {booking.products.length > 0 && <div className="booking-products">
        <b>💐 {t("Give them this with the service:")}</b>
        <ul>{booking.products.map((product, index) => <li key={index}>{formatQuantity(product.quantity, product.unit)} × {t(product.name)}</li>)}</ul>
        {booking.hasMessage && <p>♥ {t("It carries a QR card with a private message. Give them the card too.")}</p>}
        <small className={booking.productsArrived ? "on" : "off"}>{booking.productsArrived ? `✓ ${t("It has arrived at your place")}` : t("Mesob brings it to you before the service")}</small>
      </div>}
      <form className="booking-finish" onSubmit={(event) => void finish(event)} noValidate>
        <label className="field-label">{t("{name}'s service code", { name: firstName })}
          <input value={code} onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, 12))} placeholder="XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={error ? true : undefined} />
        </label>
        <button type="submit" className="button button-dark" disabled={busy || code.replace(/[\s-]/g, "").length < 8}>{busy ? t("Saving…") : t("Finish")} <span>✓</span></button>
        <p className="service-hint">{t("Type it once they've had the service and the gift is in their hands.")}</p>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
      </form>
    </article>
  );
}
