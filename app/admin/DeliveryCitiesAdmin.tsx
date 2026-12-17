"use client";

import { type FormEvent, useEffect, useState } from "react";
import LocationPicker, { type MapPoint } from "../components/LocationPicker";
import { SubmitButton, readApiError } from "../components/form";
import { checkCity, cityLimits, type AdminDeliveryCity, type DeliveryCityInput } from "../lib/deliveryCities";

// Admin → Shipping: the cities customers can send to. Each has its middle on the map and how far
// from there deliveries go; addresses and pins outside are refused at checkout.

type Draft = { id?: string; name: string; nameAm: string; radius: string; pin: MapPoint | null; active: boolean };
const emptyDraft: Draft = { name: "", nameAm: "", radius: "15", pin: null, active: true };

export default function DeliveryCitiesAdmin() {
  const [cities, setCities] = useState<AdminDeliveryCity[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch("/api/admin/delivery-cities", { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The delivery cities could not be loaded."));
      const loaded = await response.json() as AdminDeliveryCity[];
      if (active) setCities(loaded);
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "The delivery cities could not be loaded."); });
    return () => { active = false; };
  }, []);

  async function send(method: "POST" | "PUT" | "DELETE", id: string | undefined, body: DeliveryCityInput | undefined, done: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/delivery-cities${id ? `/${id}` : ""}`, {
        method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The city could not be saved."));
      setCities(await response.json() as AdminDeliveryCity[]);
      setDraft(null);
      setNotice(done);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The city could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const checked = checkCity({ name: draft.name, nameAm: draft.nameAm, radiusKm: Number(draft.radius), latitude: draft.pin?.latitude, longitude: draft.pin?.longitude, active: draft.active });
    if ("error" in checked) {
      setNotice("");
      return setError(checked.error);
    }
    void send(draft.id ? "PUT" : "POST", draft.id, checked.city, draft.id ? `${checked.city.name} is saved.` : `${checked.city.name} is added. Customers can send there now.`);
  }

  const open = (next: Draft | null) => { setError(""); setNotice(""); setDraft(next); };

  return (
    <section className="word-cards-admin delivery-cities" aria-label="Delivery cities">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Where you deliver</p>
          <h2>Delivery cities</h2>
          <p>Customers can send only to these cities. Orders already placed go on as they are.</p>
        </div>
        {cities && !draft && <button type="button" className="button button-dark" onClick={() => open(emptyDraft)}>Add a city <span>+</span></button>}
      </div>
      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {!cities && !error && <p className="word-card-empty">Loading cities…</p>}

      {draft && (
        <form className="product-editor shipping-editor" key={draft.id ?? "new"} onSubmit={save} noValidate>
          <h3>{draft.id ? `Change ${draft.name}` : "Add a city"}</h3>
          <div className="form-pair">
            <label className="field-label">City
              <input value={draft.name} maxLength={cityLimits.name.max} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Adama" />
            </label>
            <label className="field-label">Name in Amharic
              <input lang="am" value={draft.nameAm} maxLength={cityLimits.name.max} onChange={(event) => setDraft({ ...draft, nameAm: event.target.value })} placeholder="አዳማ" />
            </label>
          </div>
          <div className="field-label location-field">
            <span className="location-label">The middle of the city</span>
            <LocationPicker value={draft.pin} onChange={(pin) => setDraft((current) => current && { ...current, pin })} />
          </div>
          <label className="field-label">Deliver up to this far from the middle (km)
            <input type="number" inputMode="decimal" min={cityLimits.radiusKm.min} max={cityLimits.radiusKm.max} step="0.5" value={draft.radius} onChange={(event) => setDraft({ ...draft, radius: event.target.value })} />
          </label>
          <p className="shipping-note">Measured in a straight line. A map pin farther than this is refused.</p>
          <SubmitButton busy={busy} busyLabel="Saving…" className="button button-dark">{draft.id ? "Save" : "Add the city"}</SubmitButton>
          <button type="button" className="button button-outline sale-cancel" disabled={busy} onClick={() => open(null)}>Cancel</button>
        </form>
      )}

      {cities && (
        <ul className="delivery-city-list">
          {cities.map(({ id, ...city }) => (
            <li key={id} className={city.active ? "" : "off"}>
              <span><b>{city.name}{city.nameAm && <> · <span lang="am">{city.nameAm}</span></>}</b><small>{city.active ? "✓ Delivering" : "Turned off"} · up to {city.radiusKm} km from the middle</small></span>
              <span className="delivery-city-actions">
                <button type="button" className="text-button" disabled={busy} onClick={() => void send("PUT", id, { ...city, active: !city.active }, city.active ? `${city.name} is turned off.` : `${city.name} is turned on.`)}>{city.active ? "Turn off" : "Turn on"}</button>
                <button type="button" className="text-button" disabled={busy} onClick={() => open({ id, name: city.name, nameAm: city.nameAm, radius: String(city.radiusKm), pin: { latitude: city.latitude, longitude: city.longitude }, active: city.active })}>Change</button>
                <button type="button" className="text-button" disabled={busy} onClick={() => { if (window.confirm(`Remove ${city.name}? Customers can't send there any more.`)) void send("DELETE", id, undefined, `${city.name} is removed.`); }}>Remove</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
