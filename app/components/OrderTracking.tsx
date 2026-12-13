"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LatLngTuple, Map as LeafletMap, Marker } from "leaflet";
import { usePreferences } from "./Preferences";
import { tKey } from "../lib/i18n";
import { isOrderTracking, type OrderTracking as Tracking, type TrackingStepKey } from "../lib/tracking";

// Live tracking for one order (My orders and Admin): every step with its time and,
// while the delivery person is on the way, a map with their position. It refreshes
// by itself: every 10 s while on the way, every 45 s until delivered.

const LIVE_REFRESH_MS = 10_000;
const WAITING_REFRESH_MS = 45_000;

const stepLabels: Record<TrackingStepKey, string> = {
  placed: tKey("Order placed"),
  paid: tKey("Paid"),
  assigned: tKey("Delivery person assigned"),
  accepted: tKey("Picked up and on the way"),
  locationConfirmed: tKey("{name} confirmed the location"),
  nearby: tKey("Less than 1 km away"),
  arrived: tKey("Arrived at the location"),
  delivered: tKey("Delivered"),
  opened: tKey("Gift message opened"),
  thanked: tKey("Thank-you received"),
};

const stepIcons: Record<TrackingStepKey, string> = {
  placed: "🛍️", paid: "💳", assigned: "👤", accepted: "🚚", locationConfirmed: "📍",
  nearby: "🛵", arrived: "🏁", delivered: "🎁", opened: "💌", thanked: "♥",
};

export default function OrderTracking({ orderId }: { orderId: string }) {
  const { t, lang } = usePreferences();
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const mapElement = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);
  const driverMarker = useRef<Marker | null>(null);
  const fitted = useRef(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/tracking`, { cache: "no-store" });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok || !isOrderTracking(result)) throw new Error("unavailable");
      setTracking(result);
      setError("");
    } catch {
      setError(t("Tracking couldn't be loaded. It will try again."));
    }
  }, [orderId, t]);

  useEffect(() => { void load(); }, [load]);

  // Keep refreshing until the order is delivered.
  const delivered = tracking?.status === "delivered";
  const live = Boolean(tracking?.live);
  useEffect(() => {
    if (!tracking || delivered) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, live ? LIVE_REFRESH_MS : WAITING_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [tracking, delivered, live, load]);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, [live]);

  // The map: shown while on the way, with the drop-off pin and the driver.
  const showMap = live && Boolean(tracking?.destination);
  const destination = tracking?.destination;
  useEffect(() => {
    if (!showMap || !destination || map.current) return;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapElement.current || map.current) return;
      leaflet.current = L;
      const target: LatLngTuple = [destination.latitude, destination.longitude];
      const created = L.map(mapElement.current, { center: target, zoom: 15, scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
      }).addTo(created);
      L.marker(target, {
        icon: L.divIcon({ className: "location-pin", html: "<span></span>", iconSize: [30, 40], iconAnchor: [15, 38] }),
      }).addTo(created);
      setTimeout(() => created.invalidateSize(), 200);
      map.current = created;
      setNow(Date.now()); // draw the driver straight away
    })();
    return () => {
      cancelled = true;
    };
  }, [showMap, destination]);

  useEffect(() => () => {
    map.current?.remove();
    map.current = null;
    driverMarker.current = null;
  }, []);

  useEffect(() => {
    if (!showMap && map.current) {
      map.current.remove();
      map.current = null;
      driverMarker.current = null;
      fitted.current = false;
    }
  }, [showMap]);

  const position = tracking?.position;
  useEffect(() => {
    const L = leaflet.current;
    if (!L || !map.current) return;
    if (!position) {
      driverMarker.current?.remove();
      driverMarker.current = null;
      return;
    }
    const at: LatLngTuple = [position.latitude, position.longitude];
    if (driverMarker.current) driverMarker.current.setLatLng(at);
    else {
      driverMarker.current = L.marker(at, {
        icon: L.divIcon({ className: "driver-dot", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] }),
        zIndexOffset: 500,
      }).addTo(map.current);
    }
    if (!fitted.current && destination) {
      map.current.fitBounds([at, [destination.latitude, destination.longitude]], { padding: [40, 40], maxZoom: 16 });
      fitted.current = true;
    }
  }, [position, destination, now]);

  if (!tracking) {
    return error ? <p className="tracking-error" role="status">{error}</p> : <p className="tracking-loading">{t("Loading tracking…")}</p>;
  }

  const locale = lang === "am" ? "am-ET" : undefined;
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const firstName = tracking.recipientName.split(" ")[0] || t("the recipient");
  const nextStep = tracking.steps.find((step) => !step.at)?.key;
  const seconds = tracking.position ? Math.max(0, Math.round((now - new Date(tracking.position.updatedAt).getTime()) / 1000)) : 0;
  const away = tracking.distanceMeters;

  return (
    <section className="order-tracking" aria-label={t("Live tracking for order {number}", { number: tracking.orderNumber })}>
      {live && (
        <div className="tracking-live">
          <span className="tracking-live-dot" aria-hidden="true" />
          <div aria-live="polite">
            <b>
              {tracking.driver ? t("{driver} is on the way to {name}", { driver: tracking.driver.name, name: firstName }) : t("On the way to {name}", { name: firstName })}
            </b>
            <small>
              {tracking.position
                ? <>
                    {away !== null && (away < 1000 ? t("About {meters} m away", { meters: Math.max(10, Math.round(away / 10) * 10) }) : t("About {km} km away", { km: (away / 1000).toFixed(1) }))}
                    {" · "}{seconds < 60 ? t("updated just now") : t("updated {minutes} min ago", { minutes: Math.round(seconds / 60) })}
                  </>
                : t("Waiting for the delivery person's live location.")}
            </small>
            {tracking.driver?.phone && <a href={`tel:${tracking.driver.phone}`}>✆ {tracking.driver.phone}</a>}
          </div>
        </div>
      )}
      {showMap && <div ref={mapElement} className="location-map tracking-map" role="img" aria-label={t("Map of the delivery")} />}
      <ol className="tracking-steps">
        {tracking.steps.map((step) => (
          <li key={step.key} className={step.at ? "done" : step.key === nextStep ? "next" : ""}>
            <span className="tracking-icon" aria-hidden="true">{step.at ? stepIcons[step.key] : "○"}</span>
            <span className="tracking-label">{t(stepLabels[step.key], { name: firstName })}</span>
            <small>{step.at ? when(step.at) : step.key === nextStep ? t("Next") : ""}</small>
          </li>
        ))}
      </ol>
      {error && <p className="tracking-error" role="status">{error}</p>}
    </section>
  );
}
