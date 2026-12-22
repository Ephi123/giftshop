"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type PromoCode, dealerLimits } from "../lib/dealers";
import { tKey } from "../lib/i18n";
import { formatPrice } from "../lib/shop";
import MesobLoader from "./MesobLoader";
import PromoCodes from "./PromoCodes";
import { readApiError } from "./form";
import { usePreferences } from "./Preferences";

// My shop / My services → Dealers & promo codes: what this owner gives dealers who bring orders
// for their items, and their own promo codes (the discount comes from what they earn).

type Codes = { dealerPercent: number; promoCodes: PromoCode[]; given: { dealers: number; promos: number; dealerOrders: number } };

export default function OwnerCodes({ kind }: { kind: "shop" | "service" }) {
  const { t } = usePreferences();
  const base = kind === "shop" ? "/api/shop-owner/codes" : "/api/service-owner/codes";
  const [codes, setCodes] = useState<Codes | null>(null);
  const [percent, setPercent] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(base, { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, tKey("Your codes could not be loaded.")));
    const next = await response.json() as Codes;
    setCodes(next);
    setPercent(String(next.dealerPercent));
  }, [base]);

  useEffect(() => { load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Your codes could not be loaded.")); }, [load]);

  async function savePercent(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dealerPercent: Number(percent) }) });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Dealers' share could not be saved.")));
      setNotice(Number(percent) > 0
        ? t("Saved. Dealers now earn {percent}% of your items they bring orders for.", { percent: Number(percent) })
        : t("Saved. Dealers get nothing from your items."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("Dealers' share could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  if (error && !codes) return <p className="portal-error" role="alert">{t(error)}</p>;
  if (!codes) return <div className="orders-empty"><MesobLoader /></div>;
  const items = kind === "shop" ? t("products") : t("services");
  return (
    <div className="owner-codes">
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <section className="owner-codes-part">
        <h2>{t("Dealers")}</h2>
        <p className="support-note">{t("Dealers share Mesob's products on social media with their own code. Give them a share of your {items} so they promote yours: it comes from what you earn, only on orders they bring.", { items })}</p>
        <form className="owner-dealer-percent" onSubmit={(event) => void savePercent(event)} noValidate>
          <label className="field-label">{t("Dealers' share of your {items}", { items })}
            <span className="percent-input"><input type="number" min={dealerLimits.ownerPercent.min} max={dealerLimits.ownerPercent.max} step="0.5" value={percent} onChange={(event) => setPercent(event.target.value)} /> %</span>
          </label>
          <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Saving…") : t("Save")}</button>
        </form>
        <div className="viz-tiles owner-codes-tiles">
          <div className="viz-tile"><span>{t("Orders dealers brought")}</span><b>{codes.given.dealerOrders}</b></div>
          <div className="viz-tile"><span>{t("Given to dealers")}</span><b>{formatPrice(codes.given.dealers)}</b></div>
          <div className="viz-tile"><span>{t("Your promo codes' discounts")}</span><b>{formatPrice(codes.given.promos)}</b></div>
        </div>
      </section>
      <section className="owner-codes-part">
        <h2>{t("Promo codes")}</h2>
        <PromoCodes codes={codes.promoCodes} create={base} toggle={(id) => `${base}/${id}`}
          onChange={(message) => { setNotice(message); void load(); }}
          whoPays={t("Your code takes its percent off only your {items} in the customer's bag, and the discount comes from what you earn.", { items })} />
      </section>
    </div>
  );
}
