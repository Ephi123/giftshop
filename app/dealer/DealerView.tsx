"use client";

import { useSession } from "next-auth/react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import MesobLoader from "../components/MesobLoader";
import MoneyView, { type Money } from "../components/MoneyView";
import { usePreferences } from "../components/Preferences";
import SiteHeader from "../components/SiteHeader";
import { readApiError } from "../components/form";
import { type DealerMe, dealerLimits } from "../lib/dealers";
import { showMoment } from "../lib/ethiopianCalendar";
import { publicSiteUrl } from "../lib/giftLink";
import { tKey } from "../lib/i18n";
import { formatPrice } from "../lib/shop";

// /dealer: become a dealer, and once approved, their link to share, what each order earns, and the money.
// Dealers work only by their link: whoever buys after opening it counts for them (no code to type).

export default function DealerView() {
  const { t, lang, calendar } = usePreferences();
  const { status } = useSession();
  const [me, setMe] = useState<DealerMe | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [tab, setTab] = useState<"share" | "money">("share");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/dealer", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, tKey("Your dealer account could not be loaded.")));
    const next = await response.json() as DealerMe;
    setMe(next);
    if (next.status === "approved") {
      const moneyResponse = await fetch("/api/dealer/withdrawals", { cache: "no-store" });
      if (moneyResponse.ok) setMoney(await moneyResponse.json() as Money);
    }
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    if (new URLSearchParams(window.location.search).get("tab") === "money") setTab("money");
    load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Your dealer account could not be loaded."));
  }, [status, load]);

  const when = (moment: string) => showMoment(moment, lang, calendar, { short: true });

  return (
    <main className="portal-shell dealer-page">
      <SiteHeader active="account" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("Share Mesob, earn from it")}</p>
        <h1>{t("Earn as a dealer")}</h1>
        <p>{t("Share Mesob's gifts with your own link. When someone buys through it, you earn part of that order.")}</p>
      </section>

      {status === "loading" ? <div className="orders-empty"><MesobLoader /></div> : status !== "authenticated" ? (
        <div className="orders-empty">
          <span>✦</span>
          <h3>{t("Sign in to become a dealer")}</h3>
          <p>{t("Your dealer link and earnings belong to your account.")}</p>
          <a className="button button-dark" href="/account?return=/dealer">{t("Sign in")} <span>↗</span></a>
        </div>
      ) : error ? <p className="portal-error" role="alert">{t(error)}</p> : !me ? <div className="orders-empty"><MesobLoader /></div> : (
        <section className="dealer-body">
          {notice && <p className="admin-notice" role="status">{notice}</p>}
          {me.status === "none" || me.status === "refused" ? (
            <>
              <HowItWorks settings={me.settings} />
              {me.status === "refused" && <p className="dealer-state dealer-refused">{t("Mesob didn't approve your last application.")}{me.note ? ` ${me.note}` : ""} {t("You can apply again.")}</p>}
              <Apply onDone={() => { setNotice(t("Thanks! Mesob will look at your application and tell you.")); void load(); }} />
            </>
          ) : me.status === "waiting" ? (
            <div className="dealer-state">
              <h2>{t("Your application is waiting")}</h2>
              <p>{t("Mesob is looking at it. You'll get a notification when it is answered.")}</p>
              <small>{t("Sent {date}", { date: when(me.appliedAt) })}</small>
            </div>
          ) : me.status === "stopped" ? (
            <div className="dealer-state dealer-refused">
              <h2>{t("Your dealer account is stopped")}</h2>
              <p>{me.note || t("Your link no longer counts.")} <a href="/support">{t("Write to Mesob")}</a></p>
            </div>
          ) : (
            <>
              <div className="viz-tiles dealer-summary">
                <div className="viz-tile"><span>{t("Sales from your link")}</span><b>{me.orders}</b><small>{t("Orders people bought through your link")}</small></div>
                <div className="viz-tile"><span>{t("Earned in all")}</span><b>{formatPrice(money?.balance.earned ?? 0)}</b><small>{t("Waiting for delivery: {amount}", { amount: formatPrice(money?.balance.pending ?? 0) })}</small></div>
                <div className="viz-tile dealer-balance-tile">
                  <span>{t("Your balance")}</span><b>{formatPrice(money?.balance.balance ?? 0)}</b>
                  {tab !== "money" && <button type="button" className="button button-dark" onClick={() => setTab("money")}>{t("Withdraw money")} <span>↗</span></button>}
                </div>
              </div>
              <div className="order-filter" role="group" aria-label={t("Earn as a dealer")}>
                <button type="button" className={tab === "share" ? "selected" : ""} aria-pressed={tab === "share"} onClick={() => setTab("share")}>{t("Share & earn")} <span>{me.orders}</span></button>
                <button type="button" className={tab === "money" ? "selected" : ""} aria-pressed={tab === "money"} onClick={() => setTab("money")}>{t("Money")} {money && <span>{formatPrice(money.balance.balance)}</span>}</button>
              </div>
              {tab === "money" ? (
                money ? <MoneyView money={money} kind="dealer" onDone={(message) => { setNotice(message); void load(); }} /> : <div className="orders-empty"><MesobLoader /></div>
              ) : (
                <>
                  <LinkCard code={me.code} />
                  <HowItWorks settings={me.settings} owners={me.owners} />
                  <section className="dealer-earnings">
                    <h2>{t("Sales from your link")}</h2>
                    {me.earnings.length === 0 ? <p className="support-note">{t("None yet. Share a product and it will show here.")}</p> : (
                      <ul>
                        {me.earnings.map((item, index) => (
                          <li key={index} className={item.counted ? "" : "dealer-not-counted"}>
                            <span><b>{t("Order {number}", { number: item.orderNumber })}</b><small>{when(item.placedAt)}</small></span>
                            <span className={`support-pill ${!item.counted ? "support-closed" : item.ready ? "support-customer" : "support-support"}`}>
                              {!item.counted ? t("Cancelled") : item.ready ? t("Yours") : t("Yours once delivered")}
                            </span>
                            <b>{formatPrice(item.amount)}</b>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}

function LinkCard({ code }: { code: string }) {
  const { t } = usePreferences();
  const [copied, setCopied] = useState(false);
  const link = `${publicSiteUrl(window.location.origin)}/?ref=${code}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      window.prompt(t("Copy this"), link);
    }
  }
  return (
    <div className="dealer-code-card">
      <span className="dealer-code-label">{t("Your dealer link")}</span>
      <code className="dealer-link">{link.replace(/^https?:\/\//, "")}</code>
      <div className="dealer-code-actions">
        <button type="button" className="button button-dark" onClick={() => void copy()}>{copied ? t("Copied") : t("Copy my link")}</button>
      </div>
      <ol className="dealer-steps">
        <li>{t("Open any product or service on Mesob and press Share: that link is yours too.")}</li>
        <li>{t("Post the picture and link on Telegram, TikTok, Facebook or WhatsApp.")}</li>
        <li>{t("Whoever opens it and buys within 30 days counts for you, and your share comes by itself.")}</li>
      </ol>
    </div>
  );
}

function HowItWorks({ settings, owners }: { settings: { servicePercent: number; productPercent: number }; owners?: { name: string; kind: "shop" | "service"; percent: number; pageId: string | null }[] }) {
  const { t } = usePreferences();
  return (
    <section className="dealer-how">
      <h2>{t("What you earn from each order")}</h2>
      <ul className="dealer-rates">
        <li><b>{settings.servicePercent}%</b><span>{t("of Mesob's service charge on the order")}</span></li>
        <li><b>{settings.productPercent}%</b><span>{t("of the price of Mesob's own products in it")}</span></li>
        <li><b>✦</b><span>{t("plus the share each shop or service business gives dealers on their items (below)")}</span></li>
      </ul>
      {owners && owners.length > 0 && (
        <>
          <h3>{t("Shops and services that pay dealers")}</h3>
          <ul className="dealer-owners">
            {owners.map((owner) => (
              <li key={`${owner.kind}${owner.name}`}>
                {owner.pageId ? <a href={`/sellers/${owner.pageId}`}>{owner.name}</a> : <span>{owner.name}</span>}
                <small>{owner.kind === "shop" ? t("Shop") : t("Service")}</small>
                <b>{owner.percent}%</b>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="support-note">{t("You earn it once the order is delivered (or the service is done). Cancelled or unpaid orders don't count, and your own orders don't count.")}</p>
    </section>
  );
}

function Apply({ onDone }: { onDone: () => void }) {
  const { t } = usePreferences();
  const [howShare, setHowShare] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (howShare.trim().length < dealerLimits.howShare.min) return setError(t("Tell us in a sentence or two where and how you will share Mesob's products."));
    setBusy(true);
    try {
      const response = await fetch("/api/dealer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ howShare }) });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Your application could not be sent. Please try again.")));
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("Your application could not be sent. Please try again."));
      setBusy(false);
    }
  }
  return (
    <form className="dealer-apply" onSubmit={(event) => void send(event)} noValidate>
      <h2>{t("Become a dealer")}</h2>
      <label className="field-label">{t("Where and how will you share Mesob?")}
        <textarea value={howShare} onChange={(event) => setHowShare(event.target.value)} rows={4} maxLength={dealerLimits.howShare.max}
          placeholder={t("e.g. My Telegram channel about gifts (4,000 people) and my TikTok.")} />
        <small className="character-count">{howShare.length}/{dealerLimits.howShare.max}</small>
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Sending…") : <>{t("Apply")} <span>↗</span></>}</button>
      <p className="support-note">{t("Mesob checks each application. You'll get your code once it is approved.")}</p>
    </form>
  );
}
