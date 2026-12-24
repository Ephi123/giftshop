"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import PromoCodes from "../components/PromoCodes";
import { readApiError } from "../components/form";
import { type AdminDealer, type DealerSettings, type DealerStatus, type PromoCode, dealerLimits } from "../lib/dealers";
import { formatPrice } from "../lib/shop";
import Withdrawals from "./Withdrawals";

// Admin → Dealers: applications to answer, the dealers' percents, the dealers and what they
// earned, their payouts, Mesob's promo codes and the owners' promo codes.

type Data = { dealers: AdminDealer[]; settings: DealerSettings; promoCodes: PromoCode[]; ownersCodes: PromoCode[] };
type View = "waiting" | "approved" | "other";

const statusLabel: Record<DealerStatus, string> = { waiting: "Waiting", approved: "Dealer", refused: "Refused", stopped: "Stopped" };

export default function DealersAdmin({ onCount }: { onCount?: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [view, setView] = useState<View>("waiting");
  const [servicePercent, setServicePercent] = useState("");
  const [productPercent, setProductPercent] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/dealers", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "Dealers could not be loaded."));
    const next = await response.json() as Data;
    setData(next);
    setServicePercent(String(next.settings.servicePercent));
    setProductPercent(String(next.settings.productPercent));
    onCount?.();
    return next;
  }, [onCount]);

  useEffect(() => {
    load().then((next) => { if (!next.dealers.some((dealer) => dealer.status === "waiting")) setView("approved"); })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Dealers could not be loaded."));
  }, [load]);

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy("settings");
    try {
      const response = await fetch("/api/admin/dealers", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ servicePercent: Number(servicePercent), productPercent: Number(productPercent) }) });
      if (!response.ok) throw new Error(await readApiError(response, "The percents could not be saved."));
      setNotice("Saved. New orders with a dealer's code use these percents; earlier orders keep theirs.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The percents could not be saved.");
    } finally {
      setBusy("");
    }
  }

  async function decide(dealer: AdminDealer, decision: "approve" | "refuse" | "stop" | "restart") {
    let note = "";
    if (decision === "refuse" || decision === "stop") {
      note = window.prompt(decision === "refuse" ? `Why isn't ${dealer.name} approved? They will read this.` : `Why is ${dealer.name} stopped? They will read this.`)?.trim() || "";
      if (!note) return;
    }
    setError("");
    setBusy(dealer.id);
    try {
      const response = await fetch(`/api/admin/dealers/${dealer.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, note }) });
      if (!response.ok) throw new Error(await readApiError(response, "The dealer could not be saved."));
      setNotice(decision === "approve" ? `${dealer.name} is a dealer now, with the code ${dealer.code}. They were told.`
        : decision === "restart" ? `${dealer.name}'s code works again. They were told.`
        : decision === "refuse" ? `${dealer.name} was told their application wasn't approved.`
        : `${dealer.name} is stopped: their code no longer counts. They were told.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The dealer could not be saved.");
    } finally {
      setBusy("");
    }
  }

  if (!data) return error ? <p className="portal-error" role="alert">{error}</p> : <p className="word-card-empty">Loading dealers…</p>;
  const counts = {
    waiting: data.dealers.filter((dealer) => dealer.status === "waiting").length,
    approved: data.dealers.filter((dealer) => dealer.status === "approved").length,
    other: data.dealers.filter((dealer) => dealer.status === "refused" || dealer.status === "stopped").length,
  };
  const shown = data.dealers.filter((dealer) => (view === "other" ? dealer.status === "refused" || dealer.status === "stopped" : dealer.status === view));

  return (
    <div className="dealers-admin">
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {error && <p className="portal-error" role="alert">{error}</p>}

      <section className="dealers-admin-part">
        <p className="eyebrow">Dealers</p>
        <h2>What a dealer earns from each order</h2>
        <p className="support-note">People apply on the &ldquo;Earn as a dealer&rdquo; page. Once approved, their share links carry their code; orders with it give them these percents, plus the share each shop or service owner chose for their own items (taken from what that owner earns). Their own orders never count.</p>
        <form className="dealer-settings" onSubmit={(event) => void saveSettings(event)} noValidate>
          <label className="field-label" hidden>Share of Mesob&rsquo;s service charge
            <span className="percent-input"><input type="number" min={dealerLimits.servicePercent.min} max={dealerLimits.servicePercent.max} step="0.5" value={servicePercent} onChange={(event) => setServicePercent(event.target.value)} /> %</span>
          </label>
          <label className="field-label">Share of Mesob&rsquo;s own products&rsquo; price
            <span className="percent-input"><input type="number" min={dealerLimits.productPercent.min} max={dealerLimits.productPercent.max} step="0.5" value={productPercent} onChange={(event) => setProductPercent(event.target.value)} /> %</span>
          </label>
          <button type="submit" className="button button-dark" disabled={busy === "settings"}>{busy === "settings" ? "Saving…" : "Save"}</button>
        </form>
      </section>

      <section className="dealers-admin-part">
        <div className="order-filter" role="group" aria-label="Dealers">
          {(["waiting", "approved", "other"] as const).map((option) => (
            <button key={option} type="button" className={view === option ? "selected" : ""} aria-pressed={view === option} onClick={() => setView(option)}>
              {option === "waiting" ? "Applications" : option === "approved" ? "Dealers" : "Refused & stopped"} <span>{counts[option]}</span>
            </button>
          ))}
        </div>
        {shown.length === 0 ? <p className="word-card-empty">{view === "waiting" ? "No applications waiting." : "None here."}</p> : (
          <ul className="dealer-admin-list">
            {shown.map((dealer) => (
              <li key={dealer.id}>
                <div className="dealer-admin-who">
                  <b>{dealer.name}</b>
                  <span className={`support-pill ${dealer.status === "approved" ? "support-customer" : dealer.status === "waiting" ? "support-support" : "support-closed"}`}>{statusLabel[dealer.status]}</span>
                  <small>{[dealer.phone, dealer.email].filter(Boolean).join(" · ")} · applied {new Date(dealer.appliedAt).toLocaleDateString([], { dateStyle: "medium" })}</small>
                </div>
                <p className="dealer-admin-how">&ldquo;{dealer.howShare}&rdquo;</p>
                {dealer.note && <small className="dealer-admin-note">Note to them: {dealer.note}</small>}
                <div className="dealer-admin-numbers">
                  <span>Code <b className="promo-code">{dealer.code}</b></span>
                  <span>{dealer.orders} orders</span>
                  <span>Earned <b>{formatPrice(dealer.earned)}</b></span>
                </div>
                <div className="support-actions">
                  {(dealer.status === "waiting" || dealer.status === "refused") && <button type="button" className="button button-dark" disabled={busy === dealer.id} onClick={() => void decide(dealer, "approve")}>Approve</button>}
                  {dealer.status === "waiting" && <button type="button" className="button button-outline" disabled={busy === dealer.id} onClick={() => void decide(dealer, "refuse")}>Refuse…</button>}
                  {dealer.status === "approved" && <button type="button" className="text-button" disabled={busy === dealer.id} onClick={() => void decide(dealer, "stop")}>Stop this dealer…</button>}
                  {dealer.status === "stopped" && <button type="button" className="button button-outline" disabled={busy === dealer.id} onClick={() => void decide(dealer, "restart")}>Start again</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="dealers-admin-part">
        <p className="eyebrow">Payouts</p>
        <h2>Dealers&rsquo; withdrawals</h2>
        <Withdrawals kinds={["dealer"]} onCount={onCount} />
      </section>

      <section className="dealers-admin-part">
        <p className="eyebrow">Promo codes</p>
        <h2>Mesob&rsquo;s promo codes</h2>
        <PromoCodes codes={data.promoCodes} create="/api/admin/promo-codes" toggle={(id) => `/api/admin/promo-codes/${id}`}
          onChange={(message) => { setNotice(message); void load(); }}
          whoPays="A Mesob code takes its percent off everything in the bag (not the service charge or shipping), and Mesob pays the discount. One promo code per order." />
        <h3>Shop and service owners&rsquo; codes</h3>
        <p className="support-note">Owners make these in their dashboard; the discount is only on their items and comes from what they earn. Turn one off if it is misused.</p>
        <PromoCodes codes={data.ownersCodes} toggle={(id) => `/api/admin/promo-codes/${id}`} showOwner
          onChange={(message) => { setNotice(message); void load(); }} whoPays="" />
      </section>
    </div>
  );
}
