"use client";

import { type FormEvent, useState } from "react";
import DateField from "./DateField";
import { usePreferences } from "./Preferences";
import { readApiError } from "./form";
import { saleDay, saleIsOn, saleLimits, salePrice, todayInEthiopia } from "../lib/holidaySale";
import { holidayNames } from "../lib/holidays";
import { checkOwnerSale, type OwnerSaleState } from "../lib/ownSale";
import type { SellerKind } from "../lib/sellers";
import { formatPrice } from "../lib/shop";

// An owner's own sale: a percent off all or some of what they sell (a shop's products and packages,
// or a business's services) between two days.

const holidays = Object.values(holidayNames);
const ownName = "own";

/** Something the owner sells; mark goes before its name (a package). */
export type SaleItem = { id: string; name: string; price: number; mark?: string };

export default function OwnerSaleForm({ kind, offer: { sale, onHome }, items, onSaved }: {
  kind: SellerKind;
  offer: OwnerSaleState;
  items: SaleItem[];
  onSaved: (message: string) => void;
}) {
  const { t, lang, calendar } = usePreferences();
  const today = todayInEthiopia();
  const known = sale ? holidays.findIndex((holiday) => holiday.en === sale.name) : -1;
  const [holiday, setHoliday] = useState(sale ? (known >= 0 ? String(known) : ownName) : "");
  const [name, setName] = useState(sale?.name ?? "");
  const [nameAm, setNameAm] = useState(sale?.nameAm ?? "");
  const [percent, setPercent] = useState(sale ? String(sale.percent) : "");
  const [startsOn, setStartsOn] = useState(sale?.startsOn ?? today);
  const [endsOn, setEndsOn] = useState(sale?.endsOn ?? "");
  const [allItems, setAllItems] = useState(!sale?.itemIds.length);
  // Deleted ones drop out by themselves.
  const [chosen, setChosen] = useState<string[]>(() => (sale?.itemIds || []).filter((id) => items.some((item) => item.id === id)));
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const off = Number(percent);
  const goodPercent = Number.isInteger(off) && off >= 1 && off <= saleLimits.percent;
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const listed = items.filter((item) => words.every((word) => item.name.toLowerCase().includes(word)));
  const shop = kind === "shop";

  function pickHoliday(value: string) {
    setHoliday(value);
    const picked = holidays[Number(value)];
    if (value === ownName || value === "") {
      setName("");
      setNameAm("");
    } else {
      setName(picked.en);
      setNameAm(picked.am);
    }
  }

  async function send(method: "PUT" | "DELETE", body: unknown, done: string) {
    setBusy(true);
    try {
      const response = await fetch(shop ? "/api/shop-owner/sale" : "/api/service-owner/sale", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readApiError(response, "The sale could not be saved."));
      onSaved(done);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The sale could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!holiday) return setError("Choose the holiday, or give the sale your own name.");
    const draft = { name, nameAm, percent: percent.trim() ? off : null, startsOn, endsOn, enabled: true, all: allItems, itemIds: allItems ? [] : chosen };
    const checked = checkOwnerSale(draft);
    if ("error" in checked) return setError(checked.error);
    if (endsOn < today) return setError("The last day of the sale has already passed.");
    void send("PUT", draft, startsOn > today ? t("Saved. The sale starts on {date}.", { date: saleDay(startsOn, lang, calendar) }) : shop ? t("Saved. Your products are on sale now.") : t("Saved. Your services are on sale now."));
  }

  if (!items.length) return <div className="orders-empty"><span>🏷</span><h3>{shop ? t("Add a product first.") : t("Add a service first.")}</h3><p>{t("Then you can put it on sale here.")}</p></div>;

  const state = !sale ? "" : saleIsOn(sale, today) ? t("On sale now, until {date}", { date: saleDay(sale.endsOn, lang, calendar) })
    : !sale.enabled ? t("The sale is stopped") : sale.startsOn > today ? t("Starts on {date}", { date: saleDay(sale.startsOn, lang, calendar) }) : t("The sale has ended");
  return (
    <form className="service-form service-sale-form" onSubmit={save} onChange={() => setError("")} noValidate>
      <h2>{sale ? t("Change your sale") : t("Make a holiday sale")}</h2>
      {sale && (
        <div className={`service-sale-state${saleIsOn(sale, today) ? " on" : ""}`}>
          <b>{lang === "am" && sale.nameAm ? sale.nameAm : t(sale.name)} · {t("{percent}% off", { percent: sale.percent })}</b>
          <span>{state}</span>
          <span>{onHome ? `★ ${t("Mesob shows it at the top of the home page")}` : t("It shows on your own page and prices. Mesob chooses which sales also show at the top of the home page.")}</span>
          <span className="service-sale-actions">
            {sale.endsOn >= today && <button type="button" className="text-button" disabled={busy} onClick={() => void send("PUT", { ...sale, enabled: !sale.enabled, all: !sale.itemIds.length }, sale.enabled ? t("The sale is stopped") : t("Saved."))}>{sale.enabled ? t("Stop the sale") : t("Start it again")}</button>}
            <button type="button" className="text-button" disabled={busy} onClick={() => { if (window.confirm(t("Delete this sale? Your usual prices come back."))) void send("DELETE", {}, t("The sale is deleted.")); }}>{t("Delete")}</button>
          </span>
        </div>
      )}
      <label className="field-label">{t("Which holiday?")}
        <select value={holiday} onChange={(event) => pickHoliday(event.target.value)}>
          <option value="">{t("Choose one")}</option>
          {holidays.map((item, index) => <option value={index} key={item.en}>{lang === "am" ? item.am : item.en}</option>)}
          <option value={ownName}>{t("My own name…")}</option>
        </select>
      </label>
      {holiday === ownName && (
        <div className="form-pair">
          <label className="field-label">{t("Name of the sale")}<input value={name} maxLength={saleLimits.name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field-label">{t("Name in Amharic (optional)")}<input lang="am" value={nameAm} maxLength={saleLimits.name} onChange={(event) => setNameAm(event.target.value)} /></label>
        </div>
      )}
      <label className="field-label">{t("Percent off")}<input inputMode="numeric" value={percent} placeholder="20" onChange={(event) => setPercent(event.target.value.replace(/\D/g, "").slice(0, 2))} /></label>
      <div className="form-pair">
        <DateField label={t("First day")} value={startsOn} onChange={(day) => { setError(""); setStartsOn(day); }} />
        <DateField label={t("Last day")} value={endsOn} min={startsOn > today ? startsOn : today} onChange={(day) => { setError(""); setEndsOn(day); }} />
      </div>
      <p className="service-hint">{shop ? t("Customers who order on these days pay the sale price, and you earn the sale price.") : t("Customers who book on these days pay the sale price, also for a later date.")}</p>
      {onHome && <p className="service-hint">{t("If you change this sale, it leaves the home page until Mesob chooses it again.")}</p>}
      <fieldset>
        <legend>{t("What is on sale?")}</legend>
        <div className="service-chips">
          <button type="button" className={allItems ? "selected" : ""} aria-pressed={allItems} onClick={() => { setAllItems(true); setError(""); }}>{shop ? t("All my products and packages") : t("All my services")}</button>
          <button type="button" className={!allItems ? "selected" : ""} aria-pressed={!allItems} onClick={() => { setAllItems(false); setError(""); }}>{t("Only the ones I choose")}</button>
        </div>
      </fieldset>
      {!allItems && items.length > 6 && <input className="service-sale-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search…")} aria-label={t("Search…")} />}
      <ul className="service-sale-list">
        {(allItems ? items : listed).map((item) => {
          const on = allItems || chosen.includes(item.id);
          const prices = <><b>{item.mark && `${item.mark} `}{item.name}</b><span>{on && goodPercent ? <>{formatPrice(salePrice(item.price, off))} <s>{formatPrice(item.price)}</s></> : formatPrice(item.price)}</span></>;
          return (
            <li key={item.id} className={on ? "on" : ""}>
              {allItems ? <div>{prices}</div> : (
                <button type="button" aria-pressed={on} onClick={() => { setError(""); setChosen((current) => (on ? current.filter((id) => id !== item.id) : [...current, item.id])); }}>{prices}<i>{on ? `✓ ${t("On sale")}` : `+ ${t("Add")}`}</i></button>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="form-error form-error-banner" role="alert">{t(error)}</p>}
      <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Saving…") : t("Save the sale")} <span>→</span></button>
    </form>
  );
}
