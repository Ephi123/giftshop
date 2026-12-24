"use client";

import { FormEvent, useEffect, useState } from "react";
import LocationPicker, { type FoundAddress, type MapPoint } from "./LocationPicker";
import type { PlaceGuess } from "../lib/placeHelp";
import { FieldError, FieldHint, SubmitButton, readApiError, useFormValidation } from "./form";
import { usePreferences } from "./Preferences";
import { checkOrderPlace, cityAt, findCity, type DeliveryCity } from "../lib/deliveryCities";
import { limits, validateDelivery } from "../lib/validation";

type Location = {
  recipientName: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  confirmedAt: string | null;
  editable: boolean;
};

type Fields = Pick<Location, "addressLine1" | "addressLine2" | "city" | "region">;

const sameFields = (a: Fields, b: Fields) =>
  a.addressLine1.trim() === b.addressLine1.trim() && a.addressLine2.trim() === b.addressLine2.trim() &&
  a.city.trim() === b.city.trim() && a.region.trim() === b.region.trim();

/**
 * Shown to the gift recipient (after they confirm their phone): where the sender
 * asked us to deliver, which they confirm or correct on the map or in the boxes.
 */
/** giftId: a gift message; orderId instead: an order sent as a gift without one (see /for-you). */
export default function DeliveryLocationCard({ giftId, orderId }: { giftId?: string; orderId?: string }) {
  const endpoint = orderId ? `/api/recipient/${encodeURIComponent(orderId)}/location` : `/api/gifts/${encodeURIComponent(giftId || "")}/location`;
  const { t, lang } = usePreferences();
  const [saved, setSaved] = useState<Location | null>(null);
  const [fields, setFields] = useState<Fields>({ addressLine1: "", addressLine2: "", city: "", region: "" });
  const [pin, setPin] = useState<MapPoint | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [cities, setCities] = useState<DeliveryCity[]>([]);
  useEffect(() => {
    let active = true;
    void fetch("/api/delivery-cities", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active && Array.isArray(value)) setCities(value as DeliveryCity[]); })
      .catch(() => undefined); // The server checks the place anyway.
    return () => { active = false; };
  }, []);

  // Only the address boxes are checked here; the name and phone stay as the sender entered them.
  const form = useFormValidation(fields, (values) => {
    const errors = validateDelivery({ recipientName: "Recipient", phone: "0911000000", postalCode: "", country: "Ethiopia", ...values });
    return { addressLine1: errors.addressLine1, addressLine2: errors.addressLine2, city: errors.city, region: errors.region };
  });

  function apply(location: Location) {
    setSaved(location);
    setFields({ addressLine1: location.addressLine1, addressLine2: location.addressLine2, city: location.city, region: location.region });
    setPin(typeof location.latitude === "number" && typeof location.longitude === "number"
      ? { latitude: location.latitude, longitude: location.longitude }
      : null);
  }

  useEffect(() => {
    let active = true;
    void fetch(endpoint, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, "The delivery location could not be loaded."));
        const result = await response.json() as Location;
        if (!active) return;
        apply(result);
        // Not confirmed yet: open straight on the map so they can check it.
        setEditing(!result.confirmedAt && result.editable);
      })
      .catch((cause: unknown) => {
        if (active) setLoadError(cause instanceof Error ? cause.message : "The delivery location could not be loaded.");
      });
    return () => { active = false; };
  }, [endpoint]);

  function fillFromWords(place: PlaceGuess) {
    setFields((current) => ({
      ...current,
      addressLine1: place.addressLine.slice(0, limits.addressLine1.max),
      region: (place.subCity || current.region).slice(0, limits.region.max),
      city: findCity(cities, place.city)?.name || current.city,
    }));
  }

  function fillFromMap(found: FoundAddress) {
    setFields((current) => ({
      ...current,
      addressLine1: current.addressLine1.trim() || found.addressLine1.slice(0, limits.addressLine1.max),
      region: current.region.trim() || found.region.slice(0, limits.region.max),
    }));
  }

  const unchanged = saved !== null && sameFields(fields, saved) &&
    (pin?.latitude ?? null) === saved.latitude && (pin?.longitude ?? null) === saved.longitude;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!form.check(event)) return;
    // An order from before a city was turned off can stay there.
    if (cities.length && !unchanged && (findCity(cities, fields.city) || fields.city !== saved?.city)) {
      const place = checkOrderPlace(cities, fields.city, pin, saved !== null && !findCity(cities, saved.city));
      if ("error" in place) return setError(place.error);
    }
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, latitude: pin?.latitude ?? null, longitude: pin?.longitude ?? null }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The delivery location couldn't be saved. Please try again."));
      const result = await response.json() as Location & { changed: boolean };
      apply(result);
      setEditing(false);
      setNotice(result.changed
        ? t("Thank you! We've updated the delivery location and told the delivery team.")
        : t("Thank you! The delivery location is confirmed."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The delivery location couldn't be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return null; // The gift itself shows any sign-in problem.
  if (!saved) {
    return <section className="recipient-card location-card"><div className="recipient-loading"><span className="spinner spinner-dark" aria-hidden="true" /></div></section>;
  }

  const confirmedOn = saved.confirmedAt
    ? new Date(saved.confirmedAt).toLocaleString(lang === "am" ? "am-ET" : [], { dateStyle: "medium", timeStyle: "short" })
    : "";
  const addressText = [saved.addressLine1, saved.addressLine2, saved.region, saved.city].filter(Boolean).join(", ");

  return (
    <section className="recipient-card location-card" aria-labelledby="location-card-title">
      <p className="recipient-kicker">{t("DELIVERY")}</p>
      <h2 id="location-card-title">{t("Where should we")} <em>{t("bring it?")}</em></h2>

      {!saved.editable ? (
        <p className="location-card-summary">✓ {t("Your gift has been delivered to {address}.", { address: addressText })}</p>
      ) : !editing ? (
        <>
          <p className="location-card-summary">
            <span className="location-card-pin" aria-hidden="true">📍</span> {addressText}
          </p>
          {saved.confirmedAt
            ? <p className="location-card-status confirmed">✓ {t("You confirmed this location on {date}.", { date: confirmedOn })}</p>
            : <p className="location-card-status">{t("The sender chose this location. Please check it's right.")}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          <button type="button" className="button button-outline" onClick={() => { setNotice(""); setEditing(true); }}>
            {t("Change the location")} <span>↗</span>
          </button>
        </>
      ) : (
        <form className="unlock-form location-card-form" onSubmit={(event) => void save(event)} noValidate>
          <p>{saved.latitude !== null
            ? t("The sender pinned this spot. Move the pin or fix the address if it isn't right, then confirm.")
            : t("The sender didn't pin a spot. Find yourself on the map and tap where we should bring it, then confirm.")}</p>
          <LocationPicker value={pin} onChange={(point) => {
            setPin(point);
            const city = point && cityAt(cities, point);
            if (city) setFields((current) => ({ ...current, city: city.name }));
          }} onAddressFound={fillFromMap} onPlaceChosen={fillFromWords}
            area={(() => { const chosen = findCity(cities, fields.city); return chosen ? { latitude: chosen.latitude, longitude: chosen.longitude, radiusKm: chosen.radiusKm } : null; })()} />
          <label className="field-label">{t("Street address or landmark")}
            <input value={fields.addressLine1} onChange={(event) => setFields({ ...fields, addressLine1: event.target.value })} maxLength={limits.addressLine1.max} placeholder={t("e.g. Bole, near Edna Mall")} {...form.field("addressLine1", "location")} />
            <FieldError idPrefix="location" name="addressLine1" message={form.errors.addressLine1} />
          </label>
          <label className="field-label">{t("House, apartment, floor")} <span>{t("OPTIONAL")}</span>
            <input value={fields.addressLine2} onChange={(event) => setFields({ ...fields, addressLine2: event.target.value })} maxLength={limits.addressLine2.max} placeholder={t("e.g. House no. 214, 3rd floor")} {...form.field("addressLine2", "location")} />
            <FieldError idPrefix="location" name="addressLine2" message={form.errors.addressLine2} />
          </label>
          <div className="location-card-row">
            <label className="field-label">{t("Sub-city / region")}
              <input value={fields.region} onChange={(event) => setFields({ ...fields, region: event.target.value })} maxLength={limits.region.max} placeholder={t("e.g. Bole")} {...form.field("region", "location")} />
              <FieldError idPrefix="location" name="region" message={form.errors.region} />
            </label>
            <label className="field-label">{t("City")}
              <select value={findCity(cities, fields.city)?.name ?? fields.city} onChange={(event) => setFields({ ...fields, city: event.target.value })} {...form.field("city", "location")}>
                {!findCity(cities, fields.city) && <option value={fields.city}>{fields.city}</option>}
                {cities.map((city) => <option key={city.id} value={city.name}>{lang === "am" && city.nameAm ? city.nameAm : city.name}</option>)}
              </select>
              <FieldError idPrefix="location" name="city" message={form.errors.city} />
            </label>
          </div>
          <FieldHint>{t("The delivery person uses this pin to find you.")}</FieldHint>
          {error && <p className="form-error" role="alert">{t(error)}</p>}
          <SubmitButton busy={busy} busyLabel={t("Saving…")} arrow="✓">
            {unchanged ? t("Yes, deliver it here") : t("Save the new location")}
          </SubmitButton>
          {saved.confirmedAt && (
            <button type="button" className="text-button" onClick={() => { apply(saved); setError(""); setEditing(false); }}>{t("Cancel")}</button>
          )}
        </form>
      )}
    </section>
  );
}
