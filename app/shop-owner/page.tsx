"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { usePreferences } from "../components/Preferences";
import ProductMedia from "../components/ProductMedia";
import SiteHeader from "../components/SiteHeader";
import { ChartCard, ColumnBars, RankedBars } from "../components/VizCharts";
import { readApiError } from "../components/form";
import { clockLabel, weekDays } from "../lib/services";
import { chargeInWords, checkStock, type OwnerProduct, type ShopDashboard, type ShopFees } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";
import { formatQuantity, soldByAmount, priceUnitLabel, stockUnitLabels } from "../lib/units";
import type { OwnerPackage } from "../lib/packages";
import type { OwnerSaleState } from "../lib/ownSale";
import OwnerSaleForm from "../components/OwnerSaleForm";
import PackagesView from "./PackagesView";
import ShopProductForm from "./ShopProductForm";
import SellerPageForm from "../components/SellerPageForm";
import MoneyView, { type Money } from "../components/MoneyView";
import OwnerCodes from "../components/OwnerCodes";
import PapersView, { papersMessage } from "../components/PapersView";
import { AgreeToPolicy, PolicyAgreed, type Policy } from "../components/SellerPolicy";
import { Stars } from "../components/ServiceRating";
import type { OwnerDocuments } from "../lib/trust";
import { notificationLink, notificationPlace } from "../lib/notificationLinks";
import MesobLoader from "../components/MesobLoader";
import ShopCity from "./ShopCity";

// The shop owner's page: how their products sell, their products and stock, their money, and
// their papers (business licence and national ID), which Mesob checks before anything is for sale.

type Products = { businessName: string; category: string; fees: ShopFees; products: OwnerProduct[] };
type Notice = { id: string; message: string; eventType?: string; orderId?: string | null; forRole?: string | null; createdAt: string; readAt: string | null };
type Tab = "dashboard" | "products" | "packages" | "sale" | "codes" | "page" | "money" | "papers";
const tabs: readonly Tab[] = ["dashboard", "products", "packages", "sale", "codes", "page", "money", "papers"];

async function load<T>(address: string, fallback: string): Promise<T> {
  const response = await fetch(address, { cache: "no-store" });
  if (!response.ok) throw new Error(await readApiError(response, fallback));
  return await response.json() as T;
}

export default function ShopOwnerPage() {
  const { data: session, status } = useSession();
  const { t, lang } = usePreferences();
  const isOwner = Boolean(session?.user?.roles.includes("shop_owner"));
  const [products, setProducts] = useState<Products | null>(null);
  const [packages, setPackages] = useState<OwnerPackage[]>([]);
  const [offer, setOffer] = useState<OwnerSaleState>({ sale: null, onHome: false });
  const [dashboard, setDashboard] = useState<ShopDashboard | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [papers, setPapers] = useState<OwnerDocuments | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [news, setNews] = useState<Notice[]>([]);
  const [tab, setTab] = useState<Tab>("dashboard");
  // Arriving from a notification (?tab=…): open that tab.
  useEffect(() => {
    const asked = new URL(window.location.href).searchParams.get("tab") as Tab | null;
    if (asked && tabs.includes(asked)) setTab(asked);
  }, []);
  const [form, setForm] = useState<{ editing: OwnerProduct | null } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const [nextProducts, nextDashboard, nextMoney, nextPapers, nextPolicy, notifications, nextPackages, nextOffer] = await Promise.all([
      load<Products>("/api/shop-owner/products", "Your products could not be loaded."),
      load<ShopDashboard>("/api/shop-owner/dashboard", "Your sales could not be loaded."),
      load<Money>("/api/shop-owner/withdrawals", "Your balance could not be loaded."),
      load<OwnerDocuments>("/api/shop-owner/documents", "Your papers could not be loaded."),
      load<Policy>("/api/shop-owner/policy", "Mesob's seller policy could not be loaded."),
      load<Notice[]>("/api/notifications", "Notifications could not be loaded."),
      load<OwnerPackage[]>("/api/shop-owner/packages", "The packages could not be loaded."),
      load<OwnerSaleState>("/api/shop-owner/sale", "Your sale could not be loaded."),
    ]);
    setProducts(nextProducts);
    setPackages(nextPackages);
    setOffer(nextOffer);
    setDashboard(nextDashboard);
    setMoney(nextMoney);
    setPapers(nextPapers);
    setPolicy(nextPolicy);
    setNews(notifications.filter((item) => !item.readAt));
  }, []);

  useEffect(() => {
    if (!isOwner) return;
    const show = () => refresh().then(() => setError("")).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Your products could not be loaded."));
    void show();
    // New sales appear by themselves.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void show(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [isOwner, refresh]);

  // A new owner starts with their papers, then a product.
  const papersMissing = papers !== null && papers.status === "missing";
  const nothingYet = products !== null && products.products.length === 0;
  useEffect(() => { if (papersMissing) setTab("papers"); else if (nothingYet) setTab("products"); }, [papersMissing, nothingYet]);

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

  const done = (message: string) => { setError(""); setNotice(message); void refresh().catch(() => undefined); };

  if (status === "loading") return <main className="portal-shell page-loading"><MesobLoader page /></main>;
  const waiting = products?.products.filter((product) => product.review === "waiting").length || 0;

  return (
    <main className="portal-shell">
      <SiteHeader active="shop-owner" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {products ? t(products.category) : t("For shop owners")}</p>
        <h1>{products ? products.businessName : t("My shop")}</h1>
        <p>{t("Your sales, products, stock and money in one place.")}</p>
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
              <h2>{t("This page is for shop owners.")}</h2>
              <p>{t("Sign in with the account Mesob made for you. No account yet? Contact Mesob.")}</p>
              {!session?.user?.id && <a className="button button-dark" href="/account?return=/shop-owner">{t("Sign in")} <span>→</span></a>}
            </>
          )}
        </section>
      ) : products === null || dashboard === null || money === null || papers === null || policy === null ? (
        !error && <div className="orders-empty"><MesobLoader /></div>
      ) : policy.agreedVersion !== policy.version ? (
        <section className="account-content">
          <AgreeToPolicy address="/api/shop-owner/policy" again={Boolean(policy.agreedVersion)} onAgreed={() => { setTab("papers"); void refresh().catch(() => undefined); }} />
        </section>
      ) : form ? (
        <section className="account-content">
          <ShopProductForm
            key={form.editing?.id || "new"}
            editing={form.editing}
            fees={products.fees}
            category={products.category}
            onCancel={() => setForm(null)}
            onSaved={() => { setForm(null); setTab("products"); done(t("Saved. Mesob checks changes before customers see them.")); }}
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
          {papers.status !== "approved" && tab !== "papers" && (
            <div className={`shop-papers-banner state-${papers.status}`}>
              <p>{papersMessage(papers, t)}</p>
              {papers.status !== "waiting" && <button type="button" className="button button-dark" onClick={() => setTab("papers")}>{t("Send my papers")} <span>→</span></button>}
            </div>
          )}
          <div className="order-filter" role="group" aria-label={t("My shop")}>
            <button type="button" className={tab === "dashboard" ? "selected" : ""} aria-pressed={tab === "dashboard"} onClick={() => setTab("dashboard")}>{t("Sales")}</button>
            <button type="button" className={tab === "products" ? "selected" : ""} aria-pressed={tab === "products"} onClick={() => setTab("products")}>{t("Products")} <span>{products.products.length}</span></button>
            <button type="button" className={tab === "packages" ? "selected" : ""} aria-pressed={tab === "packages"} onClick={() => { setNotice(""); setTab("packages"); }}>{t("Packages")} <span>{packages.length}</span></button>
            <button type="button" className={tab === "sale" ? "selected" : ""} aria-pressed={tab === "sale"} onClick={() => { setNotice(""); setTab("sale"); }}>{t("Sale")}</button>
            <button type="button" className={tab === "codes" ? "selected" : ""} aria-pressed={tab === "codes"} onClick={() => { setNotice(""); setTab("codes"); }}>{t("Dealers & promo codes")}</button>
            <button type="button" className={tab === "page" ? "selected" : ""} aria-pressed={tab === "page"} onClick={() => { setNotice(""); setTab("page"); }}>{t("My page")}</button>
            <button type="button" className={tab === "money" ? "selected" : ""} aria-pressed={tab === "money"} onClick={() => { setNotice(""); setTab("money"); }}>{t("Money")} <span>{formatPrice(money.balance.balance)}</span></button>
            <button type="button" className={tab === "papers" ? "selected" : ""} aria-pressed={tab === "papers"} onClick={() => { setNotice(""); setTab("papers"); }}>{t("Papers")} <span>{papers.status === "approved" ? "✓" : papers.status === "waiting" ? "⏳" : "!"}</span></button>
          </div>

          {tab === "dashboard" ? <><ShopCity onlyIfMissing /><SalesView dashboard={dashboard} /></>
            : tab === "packages" ? (
              <PackagesView
                packages={packages}
                products={products.products.filter((product) => product.review === "approved" && product.isActive && !product.hiddenByAdmin).map((product) => product.details)}
                papersOk={papers.status === "approved"}
                onDone={done}
              />
            )
            : tab === "sale" ? (
              <OwnerSaleForm
                key={JSON.stringify(offer)}
                kind="shop"
                offer={offer}
                items={[
                  ...products.products.map(({ id, name, price }) => ({ id, name, price })),
                  ...packages.map(({ id, name, price }) => ({ id, name, price, mark: "🧺" })),
                ]}
                onSaved={done}
              />
            )
            : tab === "codes" ? <OwnerCodes kind="shop" />
            : tab === "page" ? <><ShopCity /><SellerPageForm kind="shop" open={papers.status === "approved"} /></>
            : tab === "money" ? <MoneyView money={money} kind="shop" onDone={done} />
            : tab === "papers" ? <>
              <PapersView papers={papers} onSaved={(next, message) => { setPapers(next); done(message); }} />
              <PolicyAgreed policy={policy} />
            </>
            : (
              <>
                <div className="service-add">
                  <button type="button" className="button button-dark" disabled={papers.status !== "approved"} onClick={() => { setNotice(""); setForm({ editing: null }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{t("Add a product")} <span>+</span></button>
                  {papers.status !== "approved" && <small>{t("You can add products once Mesob checks your papers.")}</small>}
                  <small>{t("Customers see your own price. Mesob adds its service charge once on the customer's whole bag at checkout ({charge}), plus shipping. You get your price for every one sold.", { charge: chargeInWords(products.fees, t) })}</small>
                  {waiting > 0 && <small>⏳ {t("{count} waiting for Mesob's approval", { count: waiting })}</small>}
                </div>
                {products.products.length === 0
                  ? <div className="orders-empty"><span>🛍</span><h3>{t("No products yet.")}</h3><p>{papers.status === "approved" ? t("Add your first product. Mesob checks it, then customers can buy it.") : t("First send your papers. Once Mesob checks them, add your products; Mesob checks each one, then customers can buy it.")}</p></div>
                  : <div className="owner-services shop-owner-products">{products.products.map((product) => (
                    <ProductRow key={product.id} product={product} papersOk={papers.status === "approved"} onEdit={() => { setNotice(""); setForm({ editing: product }); window.scrollTo({ top: 0, behavior: "smooth" }); }} onDone={done} />
                  ))}</div>}
              </>
            )}
        </section>
      )}
      <footer className="portal-footer"><a href="/">← {t("Back to the shop")}</a><span>Mesob · መሶብ</span></footer>
    </main>
  );
}

/** One product: its state, its stock (changed in place), and what to do with it. */
function ProductRow({ product, papersOk, onEdit, onDone }: { product: OwnerProduct; papersOk: boolean; onEdit: () => void; onDone: (message: string) => void }) {
  const { t } = usePreferences();
  const [stock, setStock] = useState(String(product.stock));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const count = Number(stock);
  const byKg = soldByAmount(product.details);
  const stockOk = stock.trim() !== "" && checkStock(count, byKg) !== null;

  async function change(body: Record<string, unknown>, message: string, method = "PATCH") {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/shop-owner/products/${product.id}`, {
        method, headers: { "Content-Type": "application/json" }, ...(method === "PATCH" ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The product could not be saved."));
      onDone(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The product could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const shown = product.review === "approved" && product.isActive && !product.hiddenByAdmin && papersOk;
  return (
    <article>
      <ProductMedia src={product.images[0]} alt="" loading="lazy" />
      <div>
        <h3>{product.name}</h3>
        <p>{t("You get")} <b>{formatPrice(product.price)}</b>{priceUnitLabel(product.details) && ` ${t(priceUnitLabel(product.details))}`} · {t("{count} sold", { count: formatQuantity(product.sold, product.details.saleUnit) })}</p>
        {product.details.colors && (
          <p className="owner-product-colors">{product.details.colors.map((color) => <span key={color.name}><i style={{ backgroundColor: color.hex }} aria-hidden="true" />{t(color.name)}</span>)}</p>
        )}
        <small className={shown ? "on" : "off"}>
          {product.review === "waiting" ? `⏳ ${t("Waiting for Mesob's approval")}`
            : product.review === "not-approved" ? `✗ ${t("Not approved: {reason}", { reason: product.reviewNote || "" })}`
            : product.hiddenByAdmin ? t("Hidden by Mesob")
            : !product.isActive ? t("Not shown to customers")
            : !papersOk ? `⏳ ${t("Approved: for sale once Mesob checks your papers")}`
            : product.stock <= 0 ? t("Sold out: add stock so customers can buy it")
            : t("Customers can buy it")}
        </small>
        {product.details.sizeStock && Object.keys(product.details.sizeStock).length ? (
          <p className="shop-stock shop-stock-sizes">
            {t("In stock")}: {(product.details.sizes || []).map((size) => `${size}: ${formatQuantity(product.details.sizeStock?.[size] ?? 0, product.details.saleUnit)}`).join(" · ")}
            <small>{t("Change each choice's stock with Edit.")}</small>
          </p>
        ) : <form className="shop-stock" onSubmit={(event: FormEvent) => { event.preventDefault(); if (stockOk) void change({ stock: count }, t("{name}: {count} in stock.", { name: product.name, count: formatQuantity(count, product.details.saleUnit) })); }}>
          <label>{product.details.saleUnit && product.details.saleUnit !== "piece" ? t("In stock ({unit})", { unit: t(stockUnitLabels[product.details.saleUnit]) }) : t("In stock")}<input type="number" inputMode={byKg ? "decimal" : "numeric"} min="0" step={byKg ? "0.001" : "1"} value={stock} onChange={(event) => setStock(event.target.value)} aria-label={t("In stock")} /></label>
          <button type="submit" className="button button-outline" disabled={busy || !stockOk || count === product.stock}>{t("Save stock")}</button>
        </form>}
        {error && <p className="form-error" role="alert">{t(error)}</p>}
      </div>
      <span className="owner-service-actions">
        <button type="button" className="button button-outline" onClick={onEdit}>{t("Edit")}</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => void change({ isActive: !product.isActive }, product.isActive ? t("{name} is hidden from customers.", { name: product.name }) : t("{name} is shown again.", { name: product.name }))}>
          {product.isActive ? t("Hide") : t("Show")}
        </button>
        <button type="button" className="text-button" disabled={busy} onClick={() => {
          if (window.confirm(t("Delete {name}? Orders you already have stay.", { name: product.name }))) void change({}, t("{name} is deleted.", { name: product.name }), "DELETE");
        }}>{t("Delete")}</button>
      </span>
    </article>
  );
}

/** How the owner's products sell: totals, the last 30 days, best sellers, and when people buy. */
function SalesView({ dashboard }: { dashboard: ShopDashboard }) {
  const { t, lang } = usePreferences();
  const locale = lang === "am" ? "am-ET" : [];
  const day = (iso: string, style: "short" | "long") => new Date(`${iso}T00:00:00`).toLocaleDateString(locale, style === "short" ? { month: "short", day: "numeric" } : { dateStyle: "medium" });
  const birr = (value: number) => formatPrice(value);
  const axisBirr = (value: number) => value >= 1000 ? `${Math.round(value / 100) / 10}k` : String(Math.round(value));
  const labels: [string, string] = [t("Show chart"), t("Show as table")];
  const tip = (title: string, amount: number, items: number) => (
    <><b>{title}</b><span><i>{t("Sales")}</i> {birr(amount)}</span><span><i>{t("Pieces sold")}</i> {items.toLocaleString()}</span></>
  );
  const table = (rows: { key: string; label: string; amount: number; items: number }[], first: string) => (
    <table className="viz-table"><thead><tr><th>{first}</th><th>{t("Sales")}</th><th>{t("Pieces sold")}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.key}><td>{row.label}</td><td>{birr(row.amount)}</td><td>{row.items.toLocaleString()}</td></tr>)}</tbody></table>
  );
  const hourLabel = (hour: number) => clockLabel(`${String(hour).padStart(2, "0")}:00`, lang);
  const sold = dashboard.products.filter((product) => product.items > 0);
  const busiestDay = [...dashboard.weekdays].sort((a, b) => b.amount - a.amount)[0];
  const busiestHour = [...dashboard.hours].sort((a, b) => b.amount - a.amount)[0];

  return (
    <div className="viz-root shop-sales">
      <div className="viz-tiles">
        <div className="viz-tile"><span>{t("Today")}</span><b>{birr(dashboard.totals.today)}</b></div>
        <div className="viz-tile"><span>{t("Last 7 days")}</span><b>{birr(dashboard.totals.week)}</b></div>
        <div className="viz-tile"><span>{t("Last 30 days")}</span><b>{birr(dashboard.totals.month)}</b></div>
        <div className="viz-tile"><span>{t("All time")}</span><b>{birr(dashboard.totals.all)}</b><small>{t(dashboard.totals.orders === 1 ? "{items} pieces in 1 order" : "{items} pieces in {orders} orders", { items: dashboard.totals.items.toLocaleString(), orders: dashboard.totals.orders.toLocaleString() })}</small></div>
        <div className="viz-tile"><span>{t("Rating")}</span><b className="viz-tile-text">{dashboard.rating ? `★ ${dashboard.rating.average.toFixed(1)}` : "—"}</b><small>{dashboard.rating ? t("{count} ratings", { count: dashboard.rating.count }) : t("No ratings yet.")}</small></div>
        <div className="viz-tile"><span>{t("Best seller")}</span><b className="viz-tile-text">{sold[0] ? t(sold[0].name) : "—"}</b>{sold[0] && <small>{t("{count} sold", { count: sold[0].items })} · {birr(sold[0].amount)}</small>}</div>
      </div>
      <p className="viz-footnote">{t("What you earn (your price), from orders that were paid or are paid on delivery. Ethiopian time.")}</p>

      <ChartCard title={t("Sales per day")} subtitle={t("The last 30 days")} labels={labels}
        table={table(dashboard.days.map((row) => ({ key: row.date, label: day(row.date, "long"), amount: row.amount, items: row.items })).reverse(), t("Day"))}>
        <ColumnBars ariaLabel={t("Sales per day")} tick={axisBirr}
          rows={dashboard.days.map((row) => ({ key: row.date, label: day(row.date, "short"), value: row.amount, tooltip: tip(day(row.date, "long"), row.amount, row.items) }))} />
      </ChartCard>

      <ChartCard title={t("Which products sell most")} subtitle={t("All time, by what you earned")} labels={labels}
        table={<table className="viz-table"><thead><tr><th>{t("Product")}</th><th>{t("Sales")}</th><th>{t("Pieces sold")}</th><th>{t("Last sold")}</th><th>{t("In stock")}</th></tr></thead>
          <tbody>{dashboard.products.map((product) => <tr key={product.id}><td>{t(product.name)}</td><td>{birr(product.amount)}</td><td>{product.items.toLocaleString()}</td><td>{product.lastSold ? new Date(product.lastSold).toLocaleDateString(locale, { dateStyle: "medium" }) : "—"}</td><td>{product.stock.toLocaleString()}</td></tr>)}</tbody></table>}>
        {sold.length === 0 ? <p className="viz-empty">{t("Nothing sold yet. Sales show here as soon as customers buy.")}</p> : (
          <RankedBars ariaLabel={t("Which products sell most")} rows={sold.slice(0, 10).map((product) => ({
            key: product.id, label: t(product.name), value: product.amount, note: `${birr(product.amount)} · ${product.items.toLocaleString()}`,
            tooltip: <><b>{t(product.name)}</b><span><i>{t("Sales")}</i> {birr(product.amount)}</span><span><i>{t("Pieces sold")}</i> {product.items.toLocaleString()}</span>
              <span><i>{t("Last sold")}</i> {product.lastSold ? new Date(product.lastSold).toLocaleDateString(locale, { dateStyle: "medium" }) : "—"}</span><span><i>{t("In stock")}</i> {product.stock.toLocaleString()}</span></>,
          }))} />
        )}
      </ChartCard>

      <div className="viz-grid-2">
        <ChartCard title={t("Which days people buy")} subtitle={busiestDay && busiestDay.amount > 0 ? t("Most on {day}", { day: t(weekDays[busiestDay.day]) }) : t("All time")} labels={labels}
          table={table(dashboard.weekdays.map((row) => ({ key: String(row.day), label: t(weekDays[row.day]), amount: row.amount, items: row.items })), t("Day"))}>
          <ColumnBars ariaLabel={t("Which days people buy")} tick={axisBirr}
            rows={dashboard.weekdays.map((row) => ({ key: String(row.day), label: t(weekDays[row.day]).slice(0, 3), value: row.amount, tooltip: tip(t(weekDays[row.day]), row.amount, row.items) }))} />
        </ChartCard>
        <ChartCard title={t("What time people buy")} subtitle={busiestHour && busiestHour.amount > 0 ? t("Most around {time}", { time: hourLabel(busiestHour.hour) }) : t("All time")} labels={labels}
          table={table(dashboard.hours.filter((row) => row.items > 0).map((row) => ({ key: String(row.hour), label: hourLabel(row.hour), amount: row.amount, items: row.items })), t("Time"))}>
          <ColumnBars ariaLabel={t("What time people buy")} tick={axisBirr}
            rows={dashboard.hours.map((row) => ({ key: String(row.hour), label: String(row.hour), value: row.amount, tooltip: tip(hourLabel(row.hour), row.amount, row.items) }))} />
        </ChartCard>
      </div>

      {dashboard.ratings && dashboard.ratings.length > 0 && (
        <section className="viz-card shop-ratings">
          <header className="viz-card-head"><div><h3>{t("What buyers say")}</h3><p>{t("The latest ratings of your products")}</p></div></header>
          <ul className="service-reviews">
            {dashboard.ratings.map((rating) => (
              <li key={rating.id}>
                <div><Stars count={rating.stars} /><b>{rating.name}</b><small>{t(rating.product)} · {new Date(rating.ratedAt).toLocaleDateString(locale, { dateStyle: "medium" })}</small></div>
                {rating.text && <p>{rating.text}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** The owner's balance, taking money out, and what they took out before. */
