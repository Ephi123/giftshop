"use client";

import { useState } from "react";
import DeliveryRouteMap, { directionsLink } from "../components/DeliveryRouteMap";
import { Spinner } from "../components/form";
import { rideClassNames, rideStatusText } from "../lib/rides";
import type { DriverRide } from "../lib/server/rides";

// The delivery page: rides to services this driver gives. Each shows where to go next on the map,
// and the one button for the next step.

type Step = "picked_up" | "dropped_off" | "home_picked_up" | "home_dropped_off";

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function DriverRides({ rides, onChanged }: { rides: DriverRide[]; onChanged: (message: string) => void }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [maps, setMaps] = useState<Record<string, boolean>>({});

  async function step(ride: DriverRide, next: Step, label: string) {
    if (!window.confirm(`${label}?`)) return;
    setBusy(ride.id);
    setError("");
    try {
      const response = await fetch(`/api/delivery/rides/${ride.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step: next }) });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "The ride couldn't be updated.");
      onChanged(`${ride.orderNumber}: ${label.toLowerCase()}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The ride couldn't be updated.");
    } finally {
      setBusy("");
    }
  }

  if (!rides.length) return null;
  return (
    <section className="driver-rides" aria-label="Your rides">
      <div className="orders-heading"><div><p className="eyebrow">Rides to services</p><h2>To drive <span>{rides.length}</span></h2></div></div>
      {error && <p className="portal-error" role="alert">{error}</p>}
      <div className="customer-order-list">
        {rides.map((ride) => {
          // Where to go now: the pickup, then the service, then the pickup again (home).
          const toService = ride.status === "to_service";
          const target = toService
            ? { latitude: ride.service.latitude, longitude: ride.service.longitude, name: ride.businessName, address: ride.service.address }
            : ride.pickup ? { latitude: ride.pickup.latitude, longitude: ride.pickup.longitude, name: ride.recipientName, address: ride.pickup.address } : null;
          const next: [Step, string] | null = ride.status === "waiting" ? ["picked_up", `Picked up ${ride.recipientName.split(" ")[0]}`]
            : ride.status === "to_service" ? ["dropped_off", `Dropped off at ${ride.businessName}`]
            : ride.status === "at_service" ? ["home_picked_up", "Picked up for the ride home"]
            : ride.status === "going_home" ? ["home_dropped_off", "Dropped off home"] : null;
          return (
            <article className="customer-order delivery-card ride-card" key={ride.id}>
              <div className="customer-order-heading">
                <div><span className="order-number">{ride.orderNumber}</span><span className="order-date">{rideClassNames[ride.class]} ride{ride.roundTrip ? " · there and back" : ""}</span></div>
                <span className="status-pill">{rideStatusText[ride.status]}</span>
              </div>
              <div className="customer-delivery-address">
                <span>PASSENGER</span>
                <b>{ride.recipientName} · <a href={`tel:${ride.recipientPhone}`}>{ride.recipientPhone}</a></b>
                <p>{ride.pickup
                  ? <>Pick up <b>{when(ride.pickup.at)}</b> at {ride.pickup.address} ({ride.pickup.km} km from the service).</>
                  : <>They haven&apos;t pinned where to be picked up yet. Call them before the day.</>}</p>
                <p>Take them to <b>{ride.businessName}</b> ({ride.serviceName}), {ride.service.address}, for <b>{when(ride.startsAt)}</b>.</p>
                {target && (maps[ride.id] ? (
                  <>
                    <DeliveryRouteMap destination={{ latitude: target.latitude, longitude: target.longitude }} recipientName={target.name}
                      confirmed={Boolean(ride.pickup)} phone={ride.recipientPhone} address={target.address} />
                    <button type="button" className="text-button route-map-hide" onClick={() => setMaps((current) => ({ ...current, [ride.id]: false }))}>Hide map</button>
                  </>
                ) : (
                  <div className="location-actions">
                    <button type="button" className="location-button route-navigate" onClick={() => setMaps((current) => ({ ...current, [ride.id]: true }))}>
                      📍 {toService ? "Map to the service" : "Map to the pickup"}
                    </button>
                    <a className="location-button" href={directionsLink(target)} target="_blank" rel="noreferrer">➤ Navigate</a>
                  </div>
                ))}
              </div>
              {next && (
                <button type="button" className="button button-dark" disabled={busy === ride.id || (next[0] === "picked_up" && !ride.pickup)} onClick={() => void step(ride, next[0], next[1])}>
                  {busy === ride.id ? <>Saving… <Spinner /></> : <>{next[1]} <span>✓</span></>}
                </button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
