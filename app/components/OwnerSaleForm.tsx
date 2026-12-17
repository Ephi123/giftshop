"use client";

import { type FormEvent, useState } from "react";
import { usePreferences } from "../components/Preferences";
import { readApiError } from "../components/form";
import { saleDay, saleIsOn, saleLimits, salePrice, todayInEthiopia } from "../lib/holidaySale";
import { holidayNames } from "../lib/holidays";
import { checkServiceSale, type OwnerService, type ServiceSale } from "../lib/services";
import { formatPrice } from "../lib/shop";

// The service owner's sale: a percent off all or some of their services between two days.

const holidays = Object.values(holidayNames);
const ownName = "own";

export default function SaleForm({ sale, services, onSaved }: { sale: ServiceSale | null; services: OwnerService[]; onSaved: (message: string) => void }) {
  const { t, lang } = usePreferences();
  const today = todayInEthiopia();
  const known = sale ? holidays.findIndex((holiday) => holiday.en === sale.name) : -1;
  const [holiday, setHoliday] = useState(sale ? (known >= 0 ? String(known) : ownName) : "");
  const [name, setName] = useState(sale?.name ?? "");
  const [nameAm, setNameAm] = useState(sale?.nameAm ?? "");
  const [percent, setPercent] = useState(sale ? String(sale.percent) : "");
  const [startsOn, setStartsOn] = useState(sale?.startsOn ?? today);
  const [endsOn, setEndsOn] = useState(sale?.endsOn ?? "");
  const [allServices, setAllServices] = useState(!sale?.serviceIds.length);
  // Deleted services drop out by themselves.
  const [chosen, setChosen] = useState<string[]>(() => (sale?.serviceIds || []).filter((id) => services.some((service) => service.id === id)));
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const off = Number(percent);
  const goodPercent = Number.isInteger(off) && off >= 1 && off <= saleLimits.percent;
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const listed = services.filter((service) => words.every((word) => service.name.toLowerCase().includes(word)));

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
      const response = await fetch("/api/service-owner/sale", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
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
    const draft = { name, nameAm, percent: percent.trim() ? off : null, startsOn, endsOn, enabled: true, allServices, serviceIds: allServices ? [] : chosen };
    const checked = checkServiceSale(draft);
    if ("error" in checked) return setError(checked.error);
    if (endsOn < today) return setError("The last day of the sale has already passed.");
    void send("PUT", draft, startsOn > today ? t("Saved. The sale starts on {date}.", { date: saleDay(startsOn, lang) }) : t("Saved. Your services are on sale now."));
  }

  if (!services.length) return <div className="orders-empty"><span>🏷</span><h3>{t("Add a service first.")}</h3><p>{t("Then you can put it on sale here.")}</p></div>;

  const state = !sale ? "" : saleIsOn(sale, today) ? t("On sale now, until {date}", { date: saleDay(sale.endsOn, lang) })
    : !sale.enabled ? t("The sale is stopped") : sale.startsOn > today ? t("Starts on {date}", { date: saleDay(sale.startsOn, lang) }) : t("The sale has ended");
  return (
    <form className="service-form service-sale-form" onSubmit={save} onChange={() => setError("")} noValidate>
      <h2>{sale ? t("Change your sale") : t("Make a holiday sale")}</h2>
      {sale && (
        <div className={`service-sale-state${saleIsOn(sale, today) ? " on" : ""}`}>
          <b>{lang === "am" && sale.nameAm ? sale.nameAm : t(sale.name)} · {t("{percent}% off", { percent: sale.percent })}</b>
          <span>{state}</span>
          <span className="service-sale-actions">
            {sale.endsOn >= today && <button type="button" className="text-button" disabled={busy} onClick={() => void send("PUT", { ...sale, enabled: !sale.enabled, allServices: !sale.serviceIds.length }, sale.enabled ? t("The sale is stopped") : t("Saved."))}>{sale.enabled ? t("Stop the sale") : t("Start it again")}</button>}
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
        <label className="field-label">{t("First day")}<input type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} /></label>
        <label className="field-label">{t("Last day")}<input type="date" value={endsOn} min={startsOn > today ? startsOn : today} onChange={(event) => setEndsOn(event.target.value)} /></label>
      </div>
      <p className="service-hint">{t("Customers who book on these days pay the sale price, also for a later date.")}</p>
      <fieldset>
        <legend>{t("What is on sale?")}</legend>
        <div className="service-chips">
          <button type="button" className={allServices ? "selected" : ""} aria-pressed={allServices} onClick={() => { setAllServices(true); setError(""); }}>{t("All my services")}</button>
          <button type="button" className={!allServices ? "selected" : ""} aria-pressed={!allServices} onClick={() => { setAllServices(false); setError(""); }}>{t("Only the ones I choose")}</button>
        </div>
      </fieldset>
      {!allServices && services.length > 6 && <input className="service-sale-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search your services…")} aria-label={t("Search your services…")} />}
      <ul className="service-sale-list">
        {(allServices ? services : listed).map((service) => {
          const on = allServices || chosen.includes(service.id);
          const prices = <><b>{service.includes.length > 0 && "🎁 "}{service.name}</b><span>{on && goodPercent ? <>{formatPrice(salePrice(service.price, off))} <s>{formatPrice(service.price)}</s></> : formatPrice(service.price)}</span></>;
          return (
            <li key={service.id} className={on ? "on" : ""}>
              {allServices ? <div>{prices}</div> : (
                <button type="button" aria-pressed={on} onClick={() => { setError(""); setChosen((current) => (on ? current.filter((id) => id !== service.id) : [...current, service.id])); }}>{prices}<i>{on ? `✓ ${t("On sale")}` : `+ ${t("Add")}`}</i></button>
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
