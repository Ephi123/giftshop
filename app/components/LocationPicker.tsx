"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import { usePreferences } from "./Preferences";

export type MapPoint = { latitude: number; longitude: number };

/** Address parts found for a pinned point (OpenStreetMap / Nominatim). Empty when unknown. */
export type FoundAddress = { addressLine1: string; city: string; region: string; country: string; label: string };

type Props = {
  value: MapPoint | null;
  onChange: (point: MapPoint | null) => void;
  /** Called after a pin is placed, with the address OpenStreetMap has for that spot. */
  onAddressFound?: (address: FoundAddress) => void;
};

// Addis Ababa, where most deliveries go.
const DEFAULT_CENTER: [number, number] = [9.0108, 38.7613];
const DEFAULT_ZOOM = 12;
const PIN_ZOOM = 17;

const round = (value: number) => Math.round(value * 1e6) / 1e6;

async function lookUpAddress(point: MapPoint, lang: string, signal: AbortSignal): Promise<FoundAddress | null> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.search = new URLSearchParams({
    format: "jsonv2",
    lat: String(point.latitude),
    lon: String(point.longitude),
    zoom: "18",
    addressdetails: "1",
    "accept-language": lang === "am" ? "am,en" : "en",
  }).toString();
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  const data = await response.json() as { display_name?: string; name?: string; address?: Record<string, string> };
  const a = data.address || {};
  const street = [a.road, a.house_number].filter(Boolean).join(" ");
  const area = a.neighbourhood || a.quarter || a.suburb || "";
  return {
    addressLine1: [data.name && data.name !== a.road ? data.name : "", street, area].filter(Boolean).join(", "),
    city: a.city || a.town || a.village || a.state || "",
    region: a.city_district || a.suburb || a.county || "",
    country: a.country || "",
    label: data.display_name || "",
  };
}

export type PlaceResult = MapPoint & { name: string; detail: string };

/** Finds places by name (OpenStreetMap / Nominatim), in Ethiopia first, then anywhere. */
async function searchPlaces(query: string, lang: string, signal: AbortSignal): Promise<PlaceResult[]> {
  const run = async (inEthiopia: boolean) => {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({
      q: query,
      format: "jsonv2",
      limit: "6",
      addressdetails: "0",
      "accept-language": lang === "am" ? "am,en" : "en",
      ...(inEthiopia ? { countrycodes: "et" } : {}),
    }).toString();
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error("search failed");
    const rows = await response.json() as { lat: string; lon: string; name?: string; display_name: string }[];
    const seen = new Set<string>();
    return rows.map((row) => {
      const parts = row.display_name.split(", ");
      const name = row.name || parts[0];
      return {
        latitude: round(Number(row.lat)),
        longitude: round(Number(row.lon)),
        name,
        detail: parts.filter((part) => part !== name).slice(0, 4).join(", "),
      };
    }).filter((place) => {
      // The same building is often mapped twice (as a point and as an outline).
      const key = `${place.name}|${place.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const local = await run(true);
  return local.length ? local : run(false);
}

export default function LocationPicker({ value, onChange, onAddressFound }: Props) {
  const { t, lang } = usePreferences();
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const placePin = useRef<(point: MapPoint, zoom?: boolean) => void>(() => undefined);
  const lookup = useRef<AbortController | null>(null);
  const [ready, setReady] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const [foundLabel, setFoundLabel] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const search = useRef<AbortController | null>(null);

  // Latest callbacks, so the map's event handlers never use stale ones.
  const callbacks = useRef({ onChange, onAddressFound, lang });
  callbacks.current = { onChange, onAddressFound, lang };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !element.current || map.current) return;
      const start = value ? [value.latitude, value.longitude] as [number, number] : DEFAULT_CENTER;
      const created = L.map(element.current, { center: start, zoom: value ? PIN_ZOOM : DEFAULT_ZOOM, scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
      }).addTo(created);
      const icon = L.divIcon({ className: "location-pin", html: "<span></span>", iconSize: [30, 40], iconAnchor: [15, 38] });

      placePin.current = (point, zoom = false) => {
        const latLng: [number, number] = [point.latitude, point.longitude];
        if (marker.current) marker.current.setLatLng(latLng);
        else {
          marker.current = L.marker(latLng, { icon, draggable: true, keyboard: true, title: "Delivery location" }).addTo(created);
          marker.current.on("dragend", () => {
            const moved = marker.current!.getLatLng();
            choose({ latitude: round(moved.lat), longitude: round(moved.lng) });
          });
        }
        if (zoom) created.setView(latLng, Math.max(created.getZoom(), PIN_ZOOM));
      };

      created.on("click", (event) => choose({ latitude: round(event.latlng.lat), longitude: round(event.latlng.lng) }));
      // The checkout panel animates in, so measure again once it has settled.
      setTimeout(() => created.invalidateSize(), 250);
      map.current = created;
      if (value) placePin.current(value);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      lookup.current?.abort();
      search.current?.abort();
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
    // The map is created once; later pins are placed through placePin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(point: MapPoint, zoom = false) {
    placePin.current(point, zoom);
    setMessage("");
    callbacks.current.onChange(point);
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    setFoundLabel("");
    lookUpAddress(point, callbacks.current.lang, controller.signal)
      .then((address) => {
        if (!address || controller.signal.aborted) return;
        setFoundLabel(address.label);
        callbacks.current.onAddressFound?.(address);
      })
      .catch(() => undefined);
  }

  function runSearch() {
    const text = query.trim();
    if (text.length < 2) {
      setMessage(t("Type a place, street or landmark to search."));
      return;
    }
    search.current?.abort();
    const controller = new AbortController();
    search.current = controller;
    setSearching(true);
    setMessage("");
    searchPlaces(text, lang, controller.signal)
      .then((places) => {
        if (controller.signal.aborted) return;
        setResults(places);
        if (!places.length) setMessage(t("No places found for \"{query}\". Try another name, or zoom in and tap the map.", { query: text }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage(t("Search isn't available right now. Zoom in and tap the map instead."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearching(false);
      });
  }

  function pickResult(place: PlaceResult) {
    setResults(null);
    choose(place, true);
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setMessage(t("This browser can't share its location. Tap the map instead."));
      return;
    }
    setLocating(true);
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        choose({ latitude: round(position.coords.latitude), longitude: round(position.coords.longitude) }, true);
      },
      () => {
        setLocating(false);
        setMessage(t("We couldn't get your location. Tap the map instead."));
      },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }

  function clearPin() {
    lookup.current?.abort();
    marker.current?.remove();
    marker.current = null;
    setFoundLabel("");
    onChange(null);
  }

  return (
    <div className="location-picker">
      <div className="location-search" role="search">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter searches the map; it must not submit the checkout form.
            if (event.key === "Enter") { event.preventDefault(); runSearch(); }
            if (event.key === "Escape" && results) { event.preventDefault(); event.stopPropagation(); setResults(null); }
          }}
          placeholder={t("Search a place, e.g. Edna Mall, Bole")}
          aria-label={t("Search the map for a place")}
          enterKeyHint="search"
          maxLength={120}
        />
        <button type="button" className="location-button" onClick={runSearch} disabled={searching}>
          {searching ? t("Searching…") : t("Search")}
        </button>
        {results && results.length > 0 && (
          <ul className="location-results" aria-label={t("Places found")}>
            {results.map((place) => (
              <li key={`${place.latitude},${place.longitude}`}>
                <button type="button" onClick={() => pickResult(place)}>
                  <b>{place.name}</b>
                  {place.detail && <span>{place.detail}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="location-map-wrap">
        <div ref={element} className="location-map" role="application" aria-label={t("Map: tap where the gift should be delivered")} />
        {!ready && <span className="location-map-loading">{t("Loading map…")}</span>}
      </div>
      <div className="location-actions">
        <button type="button" className="location-button" onClick={locateMe} disabled={locating}>
          <span aria-hidden="true">◎</span> {locating ? t("Finding you…") : t("Use my current location")}
        </button>
        {value && <button type="button" className="location-button location-clear" onClick={clearPin}>{t("Remove pin")}</button>}
      </div>
      <p className="location-status" aria-live="polite">
        {message || (value
          ? <>✓ {t("Pinned.")} {foundLabel && <span className="location-found">{t("Near {place}", { place: foundLabel })}</span>} {t("Drag the pin to adjust.")}</>
          : t("Search for a place, or zoom in with + and tap the exact spot: their house, office or gate."))}
      </p>
    </div>
  );
}
