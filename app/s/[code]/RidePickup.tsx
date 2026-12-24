"use client";

import { useCallback, useEffect, useState } from "react";
import LocationPicker, { type MapPoint } from "../../components/LocationPicker";
import { useT } from "../../components/Preferences";
import RideSummary from "../../components/RideSummary";
import { readApiError } from "../../components/form";
import type { OrderRide } from "../../lib/rides";

// On the recipient's booking page: the ride that comes with it. They pin where to be picked up
// (within the class's distance of the service) and see when the car comes and who drives it.

type Loaded = { ride: OrderRide | null; maxKm?: number; service?: { name: string; latitude: number; longitude: number; startsAt: string } };

export default function RidePickup({ code }: { code: string }) {
  const t = useT();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [editing, setEditing] = useState(false);
  const [spot, setSpot] = useState<MapPoint | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(`/api/rides/${encodeURIComponent(code)}`, { cache: "no-store" });
    if (response.ok) setLoaded(await response.json() as Loaded);
  }, [code]);
  useEffect(() => { void load(); }, [load]);

  if (!loaded?.ride || !loaded.service) return null;
  const { ride, service } = loaded;
  const canChange = ride.status === "waiting" && Date.parse(service.startsAt) > Date.now();
  const picking = canChange && (editing || !ride.pickup);

  async function confirm() {
    setError("");
    if (!spot) return setError(t("Put the pin where you'll be waiting."));
    setBusy(true);
    try {
      const response = await fetch(`/api/rides/${encodeURIComponent(code)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...spot, address }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The pickup spot couldn't be saved. Please try again."));
      setEditing(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("The pickup spot couldn't be saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ride-pickup" aria-label={t("Your ride")}>
      <h3>🚗 {t("A car takes you there")}</h3>
      <RideSummary ride={ride} recipient={t("you")} />
      {picking ? (
        <div className="ride-pickup-form">
          <p>{t("Where should the driver pick you up? Move the pin to the spot, within {km} km of {place}.", { km: loaded.maxKm ?? 0, place: service.name })}</p>
          <LocationPicker value={spot ?? (ride.pickup ? { latitude: ride.pickup.latitude, longitude: ride.pickup.longitude } : null)}
            onChange={setSpot} onAddressFound={(found) => setAddress((current) => current || found.label)}
            area={{ latitude: service.latitude, longitude: service.longitude, radiusKm: loaded.maxKm ?? 15 }} />
          <label className="field-label">{t("How will the driver find you?")}
            <input value={address} onChange={(event) => setAddress(event.target.value)} maxLength={200} placeholder={t("e.g. Blue gate next to the pharmacy")} />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="ride-pickup-actions">
            <button type="button" className="button button-dark" disabled={busy} onClick={() => void confirm()}>{busy ? t("Saving…") : t("Confirm the pickup spot")} <span>✓</span></button>
            {ride.pickup && <button type="button" className="button button-outline" onClick={() => setEditing(false)}>{t("Cancel")}</button>}
          </div>
        </div>
      ) : canChange && ride.pickup && (
        <button type="button" className="text-button" onClick={() => { setEditing(true); setAddress(ride.pickup?.address ?? ""); }}>{t("Change the pickup spot")}</button>
      )}
    </section>
  );
}
