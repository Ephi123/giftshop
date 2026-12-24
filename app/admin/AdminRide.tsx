"use client";

import { useState } from "react";
import { readApiError } from "../components/form";
import RideSummary from "../components/RideSummary";
import { rideClasses, rideClassNames, type OrderRide } from "../lib/rides";

// Admin → an order's ride: where it stands, who drives it (a delivery person with a car of its class
// or better), and where the driver is now.

export type RideDriver = { id: string; name: string; phone: string | null; active: boolean; vehicleClass: string | null; vehicleNote: string | null };

const rank = (value: string | null) => (value ? rideClasses.indexOf(value as (typeof rideClasses)[number]) : -1);

export default function AdminRide({ ride, recipient, drivers, onChanged }: { ride: OrderRide; recipient?: string; drivers: RideDriver[]; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState<{ latitude: number; longitude: number; at: string } | null | "none">(null);
  const fit = drivers.filter((driver) => driver.active && rank(driver.vehicleClass) >= rank(ride.class));

  async function assign(driverId: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/rides/${ride.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ driverId: driverId || null }) });
      if (!response.ok) throw new Error(await readApiError(response, "The driver could not be saved."));
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The driver could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function locate() {
    setError("");
    const response = await fetch(`/api/admin/rides/${ride.id}`, { cache: "no-store" });
    if (!response.ok) return setError(await readApiError(response, "The driver's position could not be loaded."));
    const { position: found } = await response.json() as { position: { latitude: number; longitude: number; at: string } | null };
    setPosition(found ?? "none");
  }

  return (
    <RideSummary ride={ride} recipient={recipient}>
      {ride.status === "waiting" && (
        <label className="field-label">Driver <span>{rideClassNames[ride.class]} car or better</span>
          <select value={ride.driver?.id ?? ""} disabled={busy} onChange={(event) => void assign(event.target.value)}>
            <option value="">{fit.length ? "Not assigned" : "No driver has a car of this class yet"}</option>
            {fit.map((driver) => <option key={driver.id} value={driver.id}>{driver.name} · {rideClassNames[driver.vehicleClass as keyof typeof rideClassNames]}{driver.vehicleNote ? ` · ${driver.vehicleNote}` : ""}</option>)}
          </select>
        </label>
      )}
      {ride.driver && ride.status !== "done" && ride.status !== "cancelled" && (
        <div className="ride-locate">
          <button type="button" className="text-button" onClick={() => void locate()}>🛰 Where is the driver?</button>
          {position === "none" && <small>The driver isn&apos;t sharing their location yet.</small>}
          {position && position !== "none" && (
            <small>
              Seen {Math.max(0, Math.round((Date.now() - Date.parse(position.at)) / 60_000))} min ago ·{" "}
              <a href={`https://www.google.com/maps/search/?api=1&query=${position.latitude},${position.longitude}`} target="_blank" rel="noreferrer">Open on the map</a>
            </small>
          )}
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </RideSummary>
  );
}
