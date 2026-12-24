"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { rideClassHints, rideClassNames, rideClasses, type RideClassSetting } from "../lib/rides";
import type { RideDriver } from "./AdminRide";

// Admin: ride classes and fares (Charges & shipping), and which delivery people have a car for rides
// (Delivery people).

export function RideFaresAdmin() {
  const [classes, setClasses] = useState<RideClassSetting[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void fetch("/api/admin/rides", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(await readApiError(response, "Ride settings could not be loaded."));
      setClasses((await response.json() as { classes: RideClassSetting[] }).classes);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Ride settings could not be loaded."));
  }, []);

  const change = (index: number, patch: Partial<RideClassSetting>) => setClasses((current) => current && current.map((item, at) => (at === index ? { ...item, ...patch } : item)));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/rides", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ classes }) });
      if (!response.ok) throw new Error(await readApiError(response, "Ride classes could not be saved."));
      setClasses((await response.json() as { classes: RideClassSetting[] }).classes);
      setNotice("Saved. Customers booking a service see the classes that are on.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Ride classes could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="service-fee-box shop-charge ride-fares" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">Rides to services</p>
        <label>A ride to a booked service, by class</label>
        <small>At checkout, a customer booking a service can add a ride: a Mesob driver picks the recipient up and takes them there, and home again if they choose (the fare twice). The recipient pins the pickup spot, which must be within the distance you set.</small>
      </div>
      {!classes ? <small>{error || "Loading…"}</small> : (
        <div className="ride-fare-rows">
          {classes.map((item, index) => (
            <div key={item.class} className={`ride-fare-row${item.enabled ? " on" : ""}`}>
              <label className="ride-fare-switch"><input type="checkbox" checked={item.enabled} onChange={(event) => change(index, { enabled: event.target.checked })} />
                <span><b>{rideClassNames[item.class]}</b><small>{rideClassHints[item.class]}</small></span></label>
              <label className="field-label">Fare, one way <span className="markup-input"><input type="number" min={0} step="10" value={item.fare} onChange={(event) => change(index, { fare: Number(event.target.value) })} /> birr</span></label>
              <label className="field-label">Pickup within <span className="markup-input"><input type="number" min={1} max={200} step="1" value={item.maxKm} onChange={(event) => change(index, { maxKm: Number(event.target.value) })} /> km</span></label>
            </div>
          ))}
        </div>
      )}
      <button type="submit" className="button button-dark" disabled={busy || !classes}>{busy ? "Saving…" : "Save"}</button>
      {error && classes && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
    </form>
  );
}

export function RideCarsAdmin() {
  const [drivers, setDrivers] = useState<RideDriver[] | null>(null);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");

  useEffect(() => {
    void fetch("/api/admin/rides", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(await readApiError(response, "Drivers could not be loaded."));
      setDrivers((await response.json() as { drivers: RideDriver[] }).drivers);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Drivers could not be loaded."));
  }, []);

  async function save(driver: RideDriver) {
    setError("");
    setSavedId("");
    const response = await fetch("/api/admin/rides", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ driverId: driver.id, vehicleClass: driver.vehicleClass, vehicleNote: driver.vehicleNote ?? "" }),
    });
    if (!response.ok) return setError(await readApiError(response, "The car could not be saved."));
    setSavedId(driver.id);
  }
  const change = (id: string, patch: Partial<RideDriver>) => setDrivers((current) => current && current.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  return (
    <section className="ride-cars">
      <h3>Cars for rides</h3>
      <p>Delivery people with a car can give rides to services. A ride goes to a driver whose car is its class or better.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!drivers ? <small>Loading…</small> : !drivers.length ? <small>No delivery people yet.</small> : (
        <ul>
          {drivers.map((driver) => (
            <li key={driver.id}>
              <b>{driver.name}</b>{!driver.active && <small> (not active)</small>}
              <select value={driver.vehicleClass ?? ""} onChange={(event) => change(driver.id, { vehicleClass: event.target.value || null })} aria-label={`${driver.name}'s car`}>
                <option value="">No car (parcels only)</option>
                {rideClasses.map((value) => <option key={value} value={value}>{rideClassNames[value]}</option>)}
              </select>
              <input value={driver.vehicleNote ?? ""} maxLength={80} placeholder="Car and plate, e.g. White Corolla · 3-A12345" disabled={!driver.vehicleClass}
                onChange={(event) => change(driver.id, { vehicleNote: event.target.value })} aria-label={`${driver.name}'s car and plate`} />
              <button type="button" className="button button-outline" onClick={() => void save(driver)}>{savedId === driver.id ? "Saved ✓" : "Save"}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
