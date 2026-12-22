"use client";

import { FormEvent, useEffect, useState } from "react";
import LocationPicker from "../components/LocationPicker";
import { SubmitButton, readApiError } from "../components/form";
import { formatPrice } from "../lib/shop";
import { feeForKm, isShippingRates, parcelHints, parcelNames, parcelSizes, validateShippingRates, type ParcelSize, type ShippingPoint } from "../lib/shipping";

// Admin → Charges & shipping: for each parcel size a starting price and a price per kilometre,
// and where Mesob's shop is (its products are measured from there; a shop owner's from their city).

type SizePrices = Record<ParcelSize, { initialPrice: string; pricePerKm: string }>;
const emptyPrices = Object.fromEntries(parcelSizes.map((parcel) => [parcel, { initialPrice: "", pricePerKm: "" }])) as SizePrices;

const toNumber = (text: string) => (text.trim() === "" ? 0 : Number(text));

export default function ShippingAdmin() {
  const [loaded, setLoaded] = useState(false);
  const [prices, setPrices] = useState<SizePrices>(emptyPrices);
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
      const small = { initialPrice: String(rates.initialPrice), pricePerKm: String(rates.pricePerKm) };
      // A size without its own prices costs what a small parcel does, so it starts with those.
      setPrices(Object.fromEntries(parcelSizes.map((parcel) => {
        const own = parcel === "small" ? undefined : rates.sizes?.[parcel];
        return [parcel, own ? { initialPrice: String(own.initialPrice), pricePerKm: String(own.pricePerKm) } : small];
      })) as SizePrices);
      setShop(rates.shop);
      setLoaded(true);
    })().catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "The shipping prices could not be loaded.");
    });
    return () => { active = false; };
  }, []);

  const rateOf = (parcel: ParcelSize) => ({ initialPrice: toNumber(prices[parcel].initialPrice), pricePerKm: toNumber(prices[parcel].pricePerKm) });
  const draft = {
    ...rateOf("small"), shop,
    sizes: Object.fromEntries(parcelSizes.filter((parcel) => parcel !== "small").map((parcel) => [parcel, rateOf(parcel)])),
  };
  const setPrice = (parcel: ParcelSize, field: "initialPrice" | "pricePerKm", value: string) =>
    setPrices((current) => ({ ...current, [parcel]: { ...current[parcel], [field]: value } }));
  const anyPerKm = parcelSizes.some((parcel) => rateOf(parcel).pricePerKm > 0);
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
    <p className="service-hint">The cities you deliver to are in <a href="/admin?tab=cities">Admin → Delivery cities</a>.</p>
    <section className="word-cards-admin" aria-label="Shipping">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Delivery costs</p>
          <h2>Shipping fee</h2>
          <p>Each product has a size (set in its product form). An order pays the price of its biggest item: the starting price plus the price per kilometre from where the item is sold to the customer&apos;s map pin. Mesob&apos;s products are measured from the shop pin below; a shop owner&apos;s from their shop&apos;s city. Orders already placed keep their fee.</p>
          <p>Customers abroad can send gifts anywhere in Ethiopia, also outside your delivery cities; the same prices by kilometre apply.</p>
        </div>
      </div>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {!loaded && !error && <p className="word-card-empty">Loading shipping prices…</p>}

      {loaded && (
        <form className="product-editor shipping-editor" onSubmit={save} noValidate>
          <div className="parcel-prices" role="table" aria-label="Prices by size">
            <div className="parcel-prices-row parcel-prices-head" role="row">
              <span role="columnheader">Size</span><span role="columnheader">Starting price (ETB)</span><span role="columnheader">Per km (ETB)</span><span role="columnheader">5 km · 50 km · 200 km</span>
            </div>
            {parcelSizes.map((parcel) => {
              const rate = rateOf(parcel);
              return (
                <div className="parcel-prices-row" role="row" key={parcel}>
                  <span role="cell"><b>{parcelNames[parcel]}</b><small>{parcelHints[parcel]}</small></span>
                  <label role="cell" className="field-label"><span className="visually-hidden">{parcelNames[parcel]}: starting price</span>
                    <input type="number" inputMode="decimal" min="0" step="0.01" value={prices[parcel].initialPrice} onChange={(event) => setPrice(parcel, "initialPrice", event.target.value)} placeholder="100" />
                  </label>
                  <label role="cell" className="field-label"><span className="visually-hidden">{parcelNames[parcel]}: price per km</span>
                    <input type="number" inputMode="decimal" min="0" step="0.01" value={prices[parcel].pricePerKm} onChange={(event) => setPrice(parcel, "pricePerKm", event.target.value)} placeholder="15" />
                  </label>
                  <span role="cell" className="parcel-examples">{[5, 50, 200].map((km) => formatPrice(feeForKm(rate, km))).join(" · ")}</span>
                </div>
              );
            })}
          </div>
          <div className="field-label location-field">
            <span className="location-label">Where the shop is</span>
            <LocationPicker value={shop} onChange={setShop} />
          </div>
          {!("error" in checked) && (
            <p className="shipping-examples">
              {parcelSizes.every((parcel) => rateOf(parcel).initialPrice === 0 && rateOf(parcel).pricePerKm === 0)
                ? "All prices are 0, so shipping is free."
                : <>For example, a medium gift 5 km away pays <b>{formatPrice(feeForKm(rateOf("medium"), 5))}</b>; a very large one 200 km away pays <b>{formatPrice(feeForKm(rateOf("xl"), 200))}</b>.</>}
            </p>
          )}
          <p className="shipping-note">Distance is measured in a straight line, so roads are usually a little longer.{anyPerKm ? " Customers must pin the delivery spot before they can pay." : ""}</p>
          <SubmitButton busy={saving} busyLabel="Saving…" className="button button-dark">Save shipping prices</SubmitButton>
        </form>
      )}
    </section>
    </>
  );
}
