"use client";

import { useEffect, useState } from "react";
import { cityAt, type DeliveryCity } from "../lib/deliveryCities";
import { shippingKm, type ShippingPoint } from "../lib/shipping";
import { usePreferences } from "./Preferences";
import { usePricing } from "../lib/usePricing";

/**
 * Where the customer is shopping from: a delivery city they chose, or their phone's location
 * (only when they tap "Use my location"; it stays on this device). Shop products from that city
 * and services near them come first; everything else still shows after.
 */

export type NearMe = { cityId: string; point: ShippingPoint | null };

const KEY = "mesob-near-me";
const EVENT = "mesob-near-me";

export function readNearMe(): NearMe | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY) || "null") as NearMe | null;
    return value && typeof value.cityId === "string" ? value : null;
  } catch {
    return null;
  }
}

export function saveNearMe(value: NearMe | null) {
  try {
    if (value) window.localStorage.setItem(KEY, JSON.stringify(value));
    else window.localStorage.removeItem(KEY);
  } catch { /* private mode: it lasts this visit only */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
}

/** The customer's place, the same on every part of the page. */
export function useNearMe(): NearMe | null {
  const [near, setNear] = useState<NearMe | null>(null);
  useEffect(() => {
    setNear(readNearMe());
    const changed = (event: Event) => setNear((event as CustomEvent<NearMe | null>).detail);
    window.addEventListener(EVENT, changed);
    return () => window.removeEventListener(EVENT, changed);
  }, []);
  return near;
}

let citiesOnce: Promise<DeliveryCity[]> | null = null;

/** The cities Mesob delivers to, loaded once per page. */
export function useDeliveryCities(): DeliveryCity[] {
  const [cities, setCities] = useState<DeliveryCity[]>([]);
  useEffect(() => {
    citiesOnce ??= fetch("/api/delivery-cities", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => (Array.isArray(value) ? value as DeliveryCity[] : []))
      .catch(() => { citiesOnce = null; return []; });
    let active = true;
    void citiesOnce.then((list) => { if (active) setCities(list); });
    return () => { active = false; };
  }, []);
  return cities;
}

/** How far a place is from the customer (their location, or else their city's centre), in km. */
export function distanceFrom(near: NearMe | null, cities: DeliveryCity[], place: ShippingPoint): number | null {
  if (!near) return null;
  const from = near.point ?? cities.find((city) => city.id === near.cityId);
  return from ? shippingKm(from, place) : null;
}

/** Whether a place is in the customer's city: its city name, or its pin inside the city. */
export function inNearCity(near: NearMe | null, cities: DeliveryCity[], place: { city: string; latitude: number; longitude: number }): boolean {
  const city = near && cities.find((item) => item.id === near.cityId);
  if (!city) return false;
  return city.name.trim().toLowerCase() === place.city.trim().toLowerCase() || cityAt([city], place)?.id === city.id;
}

/**
 * "📍 Near: [city] · Use my location": where the customer is shopping from. Abroad it reads
 * "🎁 Sending to: [city]": people there send gifts to someone in Ethiopia, so the city is the
 * recipient's, and their own location doesn't matter.
 */
export function NearMeBar({ note }: { note?: string }) {
  const { t, lang } = usePreferences();
  const { pricing } = usePricing();
  const abroad = Boolean(pricing.country && pricing.country !== "ET");
  const cities = useDeliveryCities();
  const near = useNearMe();
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState("");

  function locate() {
    setProblem("");
    if (!("geolocation" in navigator)) { setProblem(t("This phone can't share its location. Choose your city instead.")); return; }
    setFinding(true);
    navigator.geolocation.getCurrentPosition((position) => {
      setFinding(false);
      const point = { latitude: Math.round(position.coords.latitude * 1e4) / 1e4, longitude: Math.round(position.coords.longitude * 1e4) / 1e4 };
      const city = cityAt(cities, point);
      if (!city) {
        // Outside every city: the nearest one, so the list still makes sense.
        const nearest = [...cities].sort((a, b) => shippingKm(point, a) - shippingKm(point, b))[0];
        if (nearest) saveNearMe({ cityId: nearest.id, point });
        setProblem(t("You're outside the cities Mesob delivers to. Showing what's nearest to you."));
        return;
      }
      saveNearMe({ cityId: city.id, point });
    }, () => {
      setFinding(false);
      setProblem(t("Your location wasn't shared. Choose your city instead."));
    }, { enableHighAccuracy: false, timeout: 12_000, maximumAge: 10 * 60_000 });
  }

  if (cities.length === 0) return null;
  const nameOf = (city: DeliveryCity) => (lang === "am" && city.nameAm) || city.name;
  return (
    <div className="near-me-bar">
      <label>
        <span aria-hidden="true">{abroad ? "🎁" : "📍"}</span> {abroad ? t("Sending to") : t("Near")}
        <select value={near?.cityId ?? ""} onChange={(event) => { setProblem(""); saveNearMe(event.target.value ? { cityId: event.target.value, point: null } : null); }} aria-label={abroad ? t("The city your gift goes to") : t("Your city")}>
          <option value="">{abroad ? t("Any city in Ethiopia") : t("Anywhere")}</option>
          {cities.map((city) => <option value={city.id} key={city.id}>{nameOf(city)}</option>)}
        </select>
      </label>
      {!abroad && (
        <button type="button" className="text-button" disabled={finding} onClick={locate}>
          {finding ? t("Finding you…") : near?.point ? t("Update my location") : t("Use my location")}
        </button>
      )}
      {abroad && !near && <small>{t("Abroad? Choose where your loved one lives: you pay from anywhere, we deliver in Ethiopia.")}</small>}
      {near && note && <small>{note}</small>}
      {problem && <small className="near-me-problem" role="status">{problem}</small>}
    </div>
  );
}
