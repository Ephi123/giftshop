"use client";

import { FormEvent, useEffect, useState } from "react";
import LocationPicker from "../components/LocationPicker";
import DeliveryCitiesAdmin from "./DeliveryCitiesAdmin";
import { SubmitButton, readApiError } from "../components/form";
import { formatPrice } from "../lib/shop";
import { feeForKm, isShippingRates, validateShippingRates, type ShippingPoint } from "../lib/shipping";

// Admin → Shipping: the initial price and the price per kilometre added to every
// order, and where the shop is (distances are measured from there).

const toNumber = (text: string) => (text.trim() === "" ? 0 : Number(text));

export default function ShippingAdmin() {
  const [loaded, setLoaded] = useState(false);
  const [initialPrice, setInitialPrice] = useState("");
  const [pricePerKm, setPricePerKm] = useState("");
  const [shop, setShop] = useState<ShippingPoint | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch("/api/shipping", { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The shipping prices could not be loaded."));
      const rates: unknown = await response.json();
      if (!isShippingRates(rates)) throw new Error("The shipping prices could not be loaded.");
      if (!active) return;
      setInitialPrice(String(rates.initialPrice));
      setPricePerKm(String(rates.pricePerKm));
      setShop(rates.shop);
      setLoaded(true);
    })().catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "The shipping prices could not be loaded.");
    });
    return () => { active = false; };
  }, []);

  const draft = { initialPrice: toNumber(initialPrice), pricePerKm: toNumber(pricePerKm), shop };
  const checked = validateShippingRates(draft);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/shipping", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checked.rates),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The shipping prices could not be saved."));
      setNotice("Shipping prices saved. New orders use them from now on.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The shipping prices could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
    <DeliveryCitiesAdmin />
    <section className="word-cards-admin" aria-label="Shipping">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Delivery costs</p>
          <h2>Shipping fee</h2>
          <p>Every order pays the initial price plus the price per kilometre from the shop to the customer&apos;s map pin. Orders already placed keep their fee.</p>
        </div>
      </div>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {!loaded && !error && <p className="word-card-empty">Loading shipping prices…</p>}

      {loaded && (
        <form className="product-editor shipping-editor" onSubmit={save} noValidate>
          <label className="field-label">Initial price (ETB, birr)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={initialPrice} onChange={(event) => setInitialPrice(event.target.value)} placeholder="100" />
          </label>
          <label className="field-label">Price per kilometre (ETB, birr)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={pricePerKm} onChange={(event) => setPricePerKm(event.target.value)} placeholder="15" />
          </label>
          <div className="field-label location-field">
            <span className="location-label">Where the shop is</span>
            <LocationPicker value={shop} onChange={setShop} />
          </div>
          {!("error" in checked) && (
            <p className="shipping-examples">
              {draft.initialPrice === 0 && draft.pricePerKm === 0
                ? "Both prices are 0, so shipping is free."
                : draft.pricePerKm === 0
                  ? <>Every order pays <b>{formatPrice(draft.initialPrice)}</b>, whatever the distance.</>
                  : <>For example: {[2, 5, 10].map((km, index) => <span key={km}>{index > 0 && " · "}{km} km = <b>{formatPrice(feeForKm(draft, km))}</b></span>)}</>}
            </p>
          )}
          <p className="shipping-note">Distance is measured in a straight line, so roads are usually a little longer.{draft.pricePerKm > 0 ? " Customers must pin the delivery spot before they can pay." : ""}</p>
          <SubmitButton busy={saving} busyLabel="Saving…" className="button button-dark">Save shipping prices</SubmitButton>
        </form>
      )}
    </section>
    </>
  );
}
