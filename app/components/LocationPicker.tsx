"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Circle, Map as LeafletMap, Marker } from "leaflet";
import { usePreferences } from "./Preferences";
import { placeTextLimits, type PlaceGuess } from "../lib/placeHelp";

export type MapPoint = { latitude: number; longitude: number };

/** Address parts found for a pinned point (OpenStreetMap / Nominatim). Empty when unknown. */
export type FoundAddress = { addressLine1: string; city: string; region: string; country: string; label: string };

type Props = {
  value: MapPoint | null;
  onChange: (point: MapPoint | null) => void;
  /** Called after a pin is placed, with the address OpenStreetMap has for that spot. */
  onAddressFound?: (address: FoundAddress) => void;
  /**
   * Turns on "describe it in your own words": searching also asks Gemini what the customer
   * means, and the reading they choose is handed here (to fill the address) before its pin is placed.
   */
  onPlaceChosen?: (place: PlaceGuess) => void;
  /** The delivery city chosen: the map goes there, shows how far it reaches, and searches inside it. */
  area?: MapArea | null;
};

/** A delivery city's circle: its middle and how far deliveries go. */
export type MapArea = MapPoint & { radiusKm: number };

// Two free maps, both without a key: OpenStreetMap (street and place names in Amharic and English;
// Ethiopia is mapped there best) and Esri's satellite photos with names on top, for finding the
// exact house where streets have no names. The customer switches between them on the map.
const STREET_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const STREET_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const PHOTO_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const PHOTO_NAMES = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";
const PHOTO_CREDIT = 'Satellite &copy; <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a>, Maxar, Earthstar Geographics';

/** Nominatim's viewbox (west, north, east, south) around a city's circle. */
function viewbox(area: MapArea) {
  const dLat = area.radiusKm / 111;
  const dLng = area.radiusKm / (111 * Math.max(0.2, Math.cos((area.latitude * Math.PI) / 180)));
  return [area.longitude - dLng, area.latitude + dLat, area.longitude + dLng, area.latitude - dLat].map((value) => value.toFixed(4)).join(",");
}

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
async function searchPlaces(query: string, lang: string, signal: AbortSignal, area?: MapArea | null): Promise<PlaceResult[]> {
  const run = async (inEthiopia: boolean, inCity = false) => {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({
      q: query,
      format: "jsonv2",
      limit: "6",
      addressdetails: "0",
      "accept-language": lang === "am" ? "am,en" : "en",
      ...(inEthiopia ? { countrycodes: "et" } : {}),
      ...(inCity && area ? { viewbox: viewbox(area), bounded: "1" } : {}),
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
  // In the chosen city first, then anywhere in Ethiopia, then anywhere.
  if (area) {
    const inCity = await run(true, true);
    if (inCity.length) return inCity;
  }
  const local = await run(true);
  return local.length ? local : run(false);
}

export default function LocationPicker({ value, onChange, onAddressFound, onPlaceChosen, area = null }: Props) {
  const { t, lang } = usePreferences();
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const circle = useRef<Circle | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);
  const areaRef = useRef(area);
  areaRef.current = area;
  const placePin = useRef<(point: MapPoint, zoom?: boolean) => void>(() => undefined);
  const lookup = useRef<AbortController | null>(null);
  const [ready, setReady] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const [foundLabel, setFoundLabel] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  // Gemini's readings of what the customer typed (with onPlaceChosen), and whether it is still thinking.
  const [guesses, setGuesses] = useState<PlaceGuess[] | null>(null);
  const [thinking, setThinking] = useState(false);
  const smart = Boolean(onPlaceChosen);
  const search = useRef<AbortController | null>(null);

  // Latest callbacks, so the map's event handlers never use stale ones.
  const callbacks = useRef({ onChange, onAddressFound, lang });
  callbacks.current = { onChange, onAddressFound, lang };
  const chosenCallback = useRef(onPlaceChosen);
  chosenCallback.current = onPlaceChosen;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !element.current || map.current) return;
      const start = value ? [value.latitude, value.longitude] as [number, number]
        : area ? [area.latitude, area.longitude] as [number, number] : DEFAULT_CENTER;
      const created = L.map(element.current, { center: start, zoom: value ? PIN_ZOOM : DEFAULT_ZOOM, scrollWheelZoom: false, maxZoom: 19 });
      leaflet.current = L;
      const streets = L.tileLayer(STREET_TILES, { maxZoom: 19, attribution: STREET_CREDIT });
      const photos = L.layerGroup([
        L.tileLayer(PHOTO_TILES, { maxZoom: 19, maxNativeZoom: 18, attribution: PHOTO_CREDIT }),
        L.tileLayer(PHOTO_NAMES, { maxZoom: 19, maxNativeZoom: 18 }),
      ]);
      streets.addTo(created);
      // Dark mode darkens the street map; satellite photos stay as they are.
      created.on("baselayerchange", (event) => created.getContainer().classList.toggle("satellite", event.layer === photos));
      L.control.layers({ [callbacks.current.lang === "am" ? "ካርታ" : "Map"]: streets, [callbacks.current.lang === "am" ? "ሳተላይት" : "Satellite"]: photos }, undefined, { position: "topright", collapsed: false }).addTo(created);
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

  // A city chosen: show how far it reaches, and go there unless the pin is already inside it.
  const areaKey = area ? `${area.latitude},${area.longitude},${area.radiusKm}` : "";
  useEffect(() => {
    const L = leaflet.current;
    const shown = map.current;
    if (!ready || !L || !shown) return;
    circle.current?.remove();
    circle.current = null;
    if (!area) return;
    circle.current = L.circle([area.latitude, area.longitude], {
      radius: area.radiusKm * 1000, color: "#1f6b43", weight: 1.5, opacity: 0.6, fillOpacity: 0.04, interactive: false,
    }).addTo(shown);
    const pin = marker.current?.getLatLng();
    const inside = pin && shown.distance(pin, [area.latitude, area.longitude]) <= area.radiusKm * 1000;
    if (!inside) shown.setView([area.latitude, area.longitude], area.radiusKm > 30 ? 11 : 12);
    // areaKey stands for area.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, areaKey]);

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
      setMessage(smart ? t("Describe the place in a few words, e.g. behind Edna Mall, Bole.") : t("Type a place, street or landmark to search."));
      return;
    }
    search.current?.abort();
    const controller = new AbortController();
    search.current = controller;
    setSearching(true);
    setMessage("");
    setGuesses(null);
    let mapPlaces: PlaceResult[] | null = null;
    let readings: PlaceGuess[] | null = smart && text.length >= placeTextLimits.min ? null : [];
    // Once both have answered: say so if neither found anything.
    const settle = () => {
      if (controller.signal.aborted || mapPlaces === null || readings === null) return;
      if (!mapPlaces.length && !readings.length) {
        setMessage(t("No places found for \"{query}\". Try another name, or zoom in and tap the map.", { query: text }));
      }
    };
    searchPlaces(text, lang, controller.signal, areaRef.current)
      .then((places) => {
        if (controller.signal.aborted) return;
        mapPlaces = places;
        setResults(places);
        settle();
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        mapPlaces = [];
        setResults([]);
        if (!smart) setMessage(t("Search isn't available right now. Zoom in and tap the map instead."));
        settle();
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearching(false);
      });
    if (readings === null) {
      setThinking(true);
      fetch("/api/place-help", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, placeTextLimits.max), lang }),
        signal: controller.signal,
      })
        .then((response) => (response.ok ? response.json() : { places: [] }))
        .then((answer: { places?: PlaceGuess[] }) => {
          if (controller.signal.aborted) return;
          readings = Array.isArray(answer.places) ? answer.places : [];
          setGuesses(readings);
          settle();
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          readings = [];
          setGuesses([]);
          settle();
        })
        .finally(() => {
          if (!controller.signal.aborted) setThinking(false);
        });
    }
  }

  function closeResults() {
    setResults(null);
    setGuesses(null);
  }

  /** The customer chose what they meant: their words go into the address, and the pin where it is. */
  function pickGuess(place: PlaceGuess) {
    closeResults();
    chosenCallback.current?.(place);
    if (place.point) {
      choose(place.point, true);
      if (!place.onMap) setMessage(t("We put the pin near {place}. Drag it onto the exact door.", { place: place.title }));
    } else {
      setMessage(t("Now zoom in and tap the exact spot of {place} on the map.", { place: place.title }));
    }
  }

  function pickResult(place: PlaceResult) {
    closeResults();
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
            if (event.key === "Escape" && (results || guesses)) { event.preventDefault(); event.stopPropagation(); closeResults(); }
          }}
          placeholder={smart ? t("Say where, in your words: behind Edna Mall, Bole…") : t("Search a place, e.g. Edna Mall, Bole")}
          aria-label={t("Search the map for a place")}
          enterKeyHint="search"
          maxLength={smart ? placeTextLimits.max : 120}
        />
        <button type="button" className="location-button" onClick={runSearch} disabled={searching}>
          {searching ? t("Searching…") : t("Search")}
        </button>
        {(thinking || (guesses && guesses.length > 0) || (results && results.length > 0)) && (
          <div className="location-results-panel">
            {(thinking || (guesses && guesses.length > 0)) && (
              <div className="location-guesses" aria-live="polite">
                <p className="location-results-heading">✦ {thinking ? t("Understanding what you wrote…") : t("Did you mean…?")}</p>
                {guesses && guesses.length > 0 && (
                  <ul className="location-results" aria-label={t("What you may mean")}>
                    {guesses.map((place, index) => (
                      <li key={index}>
                        <button type="button" onClick={() => pickGuess(place)}>
                          <b>{place.title}</b>
                          <span>{[place.addressLine, ...[place.subCity, place.city].filter((part) => part && !place.addressLine.toLowerCase().includes(part.toLowerCase()))].join(" · ")}</span>
                          <small className={`location-guess-tag${place.point && place.onMap ? " on-map" : ""}`}>
                            {place.point ? (place.onMap ? t("Found on the map") : t("Near here: check the pin")) : t("You tap the exact spot")}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {results && results.length > 0 && <>
            {smart && <p className="location-results-heading">{t("On the map")}</p>}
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
            </>}
            <div className="location-results-foot">
              {smart && <small>{t("Suggestions by Google Gemini. What you type is sent to Google to understand it.")}</small>}
              <button type="button" className="text-button" onClick={closeResults}>{t("None of these")}</button>
            </div>
          </div>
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
