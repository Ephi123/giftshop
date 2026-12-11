"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { LatLngTuple, Map as LeafletMap, Marker, Polyline } from "leaflet";
import type { MapPoint } from "./LocationPicker";
import { nextTurn, progressOn, readRoute } from "../lib/directions";
import type { OsrmRoute, RoadRoute } from "../lib/directions";

// For delivery people: the recipient's pinned spot, their own live position, and
// the road route between them. Routing uses the public OSRM demo server (fine for
// light use). Written steps are shown here; spoken navigation is handed to the
// phone's maps app.

type Props = {
  destination: MapPoint;
  recipientName: string;
  confirmed: boolean;
  phone?: string;
  address?: string;
  /** Open in full screen straight away, with the driver's route. */
  startFull?: boolean;
};

type RouteInfo = { meters: number; seconds: number; byRoad: boolean; next: ReturnType<typeof nextTurn> };

// Without a road route, try again after this much movement. With one, only ask for
// a new route once the driver has clearly left it.
const RE_ROUTE_AFTER_METERS = 150;
const OFF_ROUTE_METERS = 60;

function distanceMeters(a: MapPoint, b: MapPoint): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

async function roadRoute(from: MapPoint, to: MapPoint, signal: AbortSignal): Promise<RoadRoute | null> {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson&steps=true`;
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  const data = await response.json() as { routes?: OsrmRoute[] };
  const route = data.routes?.[0];
  return route ? readRoute(route) : null;
}

export function directionsLink(destination: MapPoint): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${destination.latitude},${destination.longitude}&travelmode=driving`;
}

const formatDistance = (meters: number) => meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)} km`;
const formatDuration = (seconds: number) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

export default function DeliveryRouteMap({ destination, recipientName, confirmed, phone, address, startFull = false }: Props) {
  const wrapper = useRef<HTMLDivElement>(null);
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);
  const me = useRef<Marker | null>(null);
  const line = useRef<Polyline | null>(null);
  const watch = useRef<number | null>(null);
  const routedFrom = useRef<MapPoint | null>(null);
  const request = useRef<AbortController | null>(null);
  const routing = useRef(false);
  const road = useRef<RoadRoute | null>(null);
  const progress = useRef(0);
  const [tracking, setTracking] = useState(false);
  const [route, setRoute] = useState<RouteInfo | null>(null);
  const [message, setMessage] = useState("");
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  const historyEntry = useRef(false);
  // Full screen: keep the driver in the middle of the map until they drag it.
  const [following, setFollowing] = useState(false);
  const followingRef = useRef(false);

  function setFollow(value: boolean) {
    followingRef.current = value;
    setFollowing(value);
  }

  function openFull() {
    if (fullRef.current) return;
    fullRef.current = true;
    setFull(true);
    // The phone's Back button should close the map, not leave the page.
    window.history.pushState({ ...window.history.state }, "");
    historyEntry.current = true;
    // Hides the browser's own bars where allowed. iPhones refuse this for web
    // pages; there the map still covers the whole page through CSS.
    void wrapper.current?.requestFullscreen?.().catch(() => undefined);
    if (map.current) startTracking();
  }

  function closeFull() {
    if (!fullRef.current) return;
    fullRef.current = false;
    setFull(false);
    setFollow(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    if (historyEntry.current) {
      historyEntry.current = false;
      window.history.back();
    }
  }

  function showWholeRoute() {
    setFollow(false);
    if (line.current) map.current?.fitBounds(line.current.getBounds(), { padding: [36, 36] });
    else map.current?.setView([destination.latitude, destination.longitude], 16);
  }

  function followMe() {
    if (!me.current) return;
    setFollow(true);
    map.current?.setView(me.current.getLatLng(), Math.max(map.current.getZoom(), 17));
  }

  useEffect(() => {
    if (startFull) openFull();
    // Only when the map is first opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const resized = window.setTimeout(() => {
      map.current?.invalidateSize();
      if (map.current && !followingRef.current) showWholeRoute();
    }, 250);
    if (!full) return () => window.clearTimeout(resized);
    map.current?.scrollWheelZoom.enable();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onBack = () => { historyEntry.current = false; closeFull(); };
    const onNative = () => { if (!document.fullscreenElement) closeFull(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeFull(); };
    window.addEventListener("popstate", onBack);
    document.addEventListener("fullscreenchange", onNative);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(resized);
      map.current?.scrollWheelZoom.disable();
      document.body.style.overflow = overflow;
      window.removeEventListener("popstate", onBack);
      document.removeEventListener("fullscreenchange", onNative);
      window.removeEventListener("keydown", onKey);
    };
    // The handlers only use refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !element.current || map.current) return;
      leaflet.current = L;
      const target: LatLngTuple = [destination.latitude, destination.longitude];
      const created = L.map(element.current, { center: target, zoom: 16, scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
      }).addTo(created);
      L.marker(target, {
        icon: L.divIcon({ className: "location-pin", html: "<span></span>", iconSize: [30, 40], iconAnchor: [15, 38] }),
        title: recipientName,
      }).addTo(created).bindTooltip(recipientName, { direction: "top", offset: [0, -34] });
      created.on("dragstart", () => setFollow(false));
      // Turning the phone or hiding the browser bars changes the map's size.
      const observer = new ResizeObserver(() => created.invalidateSize());
      observer.observe(element.current);
      created.on("unload", () => observer.disconnect());
      map.current = created;
      if (fullRef.current) startTracking();
    })();
    return () => {
      cancelled = true;
      request.current?.abort();
      if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
      watch.current = null;
      map.current?.remove();
      map.current = null;
      me.current = null;
      line.current = null;
    };
    // The destination of one order never changes while its map is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function drawLine(points: LatLngTuple[], byRoad: boolean) {
    const L = leaflet.current;
    if (!L || !map.current) return;
    line.current?.remove();
    line.current = L.polyline(points, byRoad
      ? { color: "#2f6fd6", weight: 5, opacity: .85 }
      : { color: "#2f6fd6", weight: 3, opacity: .7, dashArray: "6 8" }).addTo(map.current);
  }

  /** Moves the driver along the route; returns how far from it they are. */
  function followRoad(here: MapPoint): number {
    const current = road.current;
    if (!current) return Infinity;
    const { at, offRoute } = progressOn(current, here, progress.current);
    if (offRoute <= OFF_ROUTE_METERS) {
      progress.current = at;
      const left = Math.max(0, current.meters - at);
      setRoute({
        meters: left,
        seconds: current.meters ? current.seconds * (left / current.meters) : 0,
        byRoad: true,
        next: nextTurn(current, at),
      });
    }
    return offRoute;
  }

  async function updateRoute(from: MapPoint, fit: boolean) {
    routedFrom.current = from;
    routing.current = true;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const straight: LatLngTuple[] = [[from.latitude, from.longitude], [destination.latitude, destination.longitude]];
    try {
      const found = await roadRoute(from, destination, controller.signal);
      if (controller.signal.aborted) return;
      if (found) {
        drawLine(found.line, true);
        road.current = found;
        progress.current = 0;
        setRoute({ meters: found.meters, seconds: found.seconds, byRoad: true, next: nextTurn(found, 0) });
      } else throw new Error("no route");
    } catch {
      if (controller.signal.aborted) return;
      drawLine(straight, false);
      road.current = null;
      setRoute({ meters: distanceMeters(from, destination), seconds: 0, byRoad: false, next: null });
    } finally {
      if (request.current === controller) routing.current = false;
    }
    if (fit && map.current && line.current) map.current.fitBounds(line.current.getBounds(), { padding: [36, 36] });
  }

  function startTracking() {
    if (watch.current !== null) return;
    if (!navigator.geolocation) {
      setMessage("This phone can't share its location. Use “Navigate” instead.");
      return;
    }
    setMessage("Finding your position…");
    setTracking(true);
    let first = true;
    watch.current = navigator.geolocation.watchPosition(
      (position) => {
        const L = leaflet.current;
        if (!L || !map.current) return;
        const here = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setMessage("");
        if (me.current) me.current.setLatLng([here.latitude, here.longitude]);
        else {
          me.current = L.marker([here.latitude, here.longitude], {
            icon: L.divIcon({ className: "driver-dot", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] }),
            title: "You",
            zIndexOffset: 500,
          }).addTo(map.current);
        }
        if (followingRef.current) map.current.panTo([here.latitude, here.longitude]);
        const offRoute = followRoad(here);
        // Ask for a route only when it's needed, to stay gentle on the routing server.
        const moved = routedFrom.current ? distanceMeters(routedFrom.current, here) : Infinity;
        const needed = road.current
          ? offRoute > Math.max(OFF_ROUTE_METERS, Math.min(position.coords.accuracy, 150)) && moved > 40
          : moved > RE_ROUTE_AFTER_METERS;
        if (first || (needed && !routing.current)) {
          void updateRoute(here, first && !followingRef.current);
          first = false;
        }
      },
      (error) => {
        // A short loss of signal on the road: keep the route and wait for the next fix.
        if (me.current && error.code !== error.PERMISSION_DENIED) return;
        if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
        watch.current = null;
        setTracking(false);
        setMessage("We couldn't get your position. Allow location access, or use “Navigate”.");
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
    );
  }

  function stopTracking() {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    request.current?.abort();
    me.current?.remove();
    me.current = null;
    line.current?.remove();
    line.current = null;
    routedFrom.current = null;
    road.current = null;
    routing.current = false;
    progress.current = 0;
    setTracking(false);
    setRoute(null);
    setMessage("");
    map.current?.setView([destination.latitude, destination.longitude], 16);
  }

  const arrived = route !== null && route.meters < 60;
  const next = route?.next;

  return (
    <div ref={wrapper} className={`route-map${full ? " route-map-full" : ""}`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? `Map to ${recipientName}` : undefined}>
      {full && (
        <div className="route-map-top">
          <div><b>{recipientName}</b>{address && <span>{address}</span>}</div>
          <button type="button" className="location-button" onClick={closeFull}>✕ Close</button>
        </div>
      )}
      {full && next && !arrived && (
        <div className="route-map-turn">
          <span className="route-map-turn-icon" aria-hidden="true">{next.turn.icon}</span>
          <div>
            <b>{next.meters < 25 ? "Now" : `In ${formatDistance(next.meters)}`}</b>
            <p aria-live="polite">{next.turn.text}</p>
            {next.then && <small>Then: {next.then.text}</small>}
          </div>
        </div>
      )}
      <p className={`route-map-source${confirmed ? " confirmed" : ""}`}>
        {confirmed ? "✓ Location confirmed by the recipient" : "Location pinned by the sender (not yet confirmed by the recipient)"}
      </p>
      <div className="route-map-frame">
        <div ref={element} className="location-map route-map-canvas" role="application" aria-label={`Map to ${recipientName}`} />
        {!full && <button type="button" className="route-map-expand" onClick={openFull}>⛶ Full screen</button>}
      </div>
      {route && (
        <p className="route-map-summary" aria-live="polite">
          {arrived
            ? <b>You're there. Call {recipientName.split(" ")[0]} if you can't see them.</b>
            : <><b>{formatDistance(route.meters)}</b>{route.byRoad ? <> · about <b>{formatDuration(route.seconds)}</b> by road</> : " in a straight line (road route unavailable)"}</>}
        </p>
      )}
      {message && <p className="route-map-message" aria-live="polite">{message}</p>}
      <div className="location-actions">
        <a className="location-button route-navigate" href={directionsLink(destination)} target="_blank" rel="noreferrer">➤ Navigate</a>
        {full && phone && <a className="location-button" href={`tel:${phone}`}>☎ Call</a>}
        {full && tracking && route
          ? <button type="button" className="location-button" onClick={following ? showWholeRoute : followMe}>{following ? "Whole route" : "◎ Follow me"}</button>
          : full && tracking ? null : tracking
          ? <button type="button" className="location-button" onClick={stopTracking}>Stop following me</button>
          : <button type="button" className="location-button" onClick={startTracking}>◎ Show my route</button>}
      </div>
    </div>
  );
}
