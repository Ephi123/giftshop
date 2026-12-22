"use client";

import { useEffect, useMemo, useState } from "react";
import { usePreferences } from "../components/Preferences";
import { ServiceCard, nearestFirst } from "../components/ServicesSection";
import { NearMeBar, useDeliveryCities, useNearMe } from "../components/NearMe";
import SiteHeader from "../components/SiteHeader";
import { readApiError } from "../components/form";
import { translator } from "../lib/i18n";
import { compareServiceTypes, serviceTypeIcon, type Service } from "../lib/services";
import { usePricing } from "../lib/usePricing";
import MesobLoader from "../components/MesobLoader";

/** In birr, shown in the buyer's currency. */
const priceBands = [
  { key: "under-500", min: 0, max: 500 },
  { key: "500-1000", min: 500, max: 1000 },
  { key: "1000-3000", min: 1000, max: 3000 },
  { key: "over-3000", min: 3000, max: Infinity },
];

// Kept in the address too, so a category can be linked to (the menu does) and
// going back from a service shows the same list again.
const noFilters = { kind: "", q: "", place: "", price: "", rating: "", sort: "", sale: "" };
type Filters = typeof noFilters;

function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search);
  const filters = { ...noFilters };
  for (const key of Object.keys(noFilters) as (keyof Filters)[]) filters[key] = (params.get(key) || "").slice(0, 80);
  return filters;
}

const placeOf = (service: Service) => `${service.region}, ${service.city}`;

/** /services: every service and service package, with categories, search and filters. */
export default function ServicesBrowser() {
  const { t } = usePreferences();
  const { price } = usePricing();
  const [services, setServices] = useState<Service[] | null>(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState(noFilters);

  useEffect(() => {
    let active = true;
    setFilters(readFilters());
    (async () => {
      const response = await fetch("/api/services", { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The services could not be loaded."));
      const value: unknown = await response.json();
      if (active) setServices(Array.isArray(value) ? value as Service[] : []);
    })().catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "The services could not be loaded.");
    });
    return () => { active = false; };
  }, []);

  function change(next: Partial<Filters>) {
    const all = { ...filters, ...next };
    setFilters(all);
    const query = new URLSearchParams(Object.entries(all).filter(([, value]) => value)).toString();
    window.history.replaceState(window.history.state, "", query ? `/services?${query}` : "/services");
  }

  // Search finds the English and the Amharic words, whichever language is shown.
  const searchText = useMemo(() => {
    const amharic = translator("am");
    return new Map((services || []).map((service) => [service.id, [
      service.name, service.description, service.businessName, service.serviceType, amharic(service.serviceType),
      service.city, service.region, service.addressLine1, ...service.includes.map((part) => part.name),
    ].join(" ").toLowerCase()]));
  }, [services]);

  const all = services || [];
  const kinds = [...new Set(all.map((service) => service.serviceType))].sort(compareServiceTypes);
  const places = [...new Set(all.map(placeOf))].sort();
  const packages = all.filter((service) => service.includes.length > 0).length;
  const onSale = all.filter((service) => service.regularPrice).length;
  // A choice that is gone (a sale that ended, an old link) doesn't empty the page.
  const kind = kinds.includes(filters.kind) || (filters.kind === "packages" && packages > 0) ? filters.kind : "";
  const place = places.includes(filters.place) ? filters.place : "";
  const band = priceBands.find((option) => option.key === filters.price);
  const saleOnly = filters.sale === "1" && onSale > 0;
  const rated = all.some((service) => service.rating);
  const goodOnly = filters.rating === "4" && rated;
  const words = filters.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = Boolean(kind || place || band || saleOnly || goodOnly || words.length);

  const near = useNearMe();
  const cities = useDeliveryCities();
  const unsorted = all.filter((service) =>
    (!kind || (kind === "packages" ? service.includes.length > 0 : service.serviceType === kind)) &&
    (!place || placeOf(service) === place) &&
    (!band || (service.price >= band.min && service.price < band.max)) &&
    (!saleOnly || service.regularPrice !== undefined) &&
    (!goodOnly || (service.rating?.average ?? 0) >= 4) &&
    words.every((word) => searchText.get(service.id)?.includes(word)));
  // They come newest first; with the customer's place known, nearest first.
  const shown = filters.sort ? unsorted : nearestFirst(unsorted, near, cities);
  if (filters.sort === "price-asc") shown.sort((a, b) => a.price - b.price);
  if (filters.sort === "price-desc") shown.sort((a, b) => b.price - a.price);
  if (filters.sort === "rating") {
    shown.sort((a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0) || (b.rating?.count ?? 0) - (a.rating?.count ?? 0));
  }

  const chip = (value: string, icon: string, label: string, count: number) => (
    <button type="button" key={value} className={`category-chip${kind === value ? " active" : ""}`} aria-pressed={kind === value} onClick={() => change({ kind: value })}>
      <span aria-hidden="true">{icon}</span> {label} <small>{count}</small>
    </button>
  );

  return (
    <main className="portal-shell">
      <SiteHeader active="services" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("A day to remember")}</p>
        <h1>{t("Give them")}<br /><em>{t("time for themselves.")}</em></h1>
        <p>{t("Choose a service and a date, and add a gift if you like. We text them the place, the time and their service code.")}</p>
      </section>
      {error ? <p className="portal-error" role="alert">{t(error)}</p> : services === null ? (
        <div className="orders-empty"><MesobLoader /></div>
      ) : services.length === 0 ? (
        <div className="orders-empty"><span>♡</span><h3>{t("No services yet.")}</h3><p>{t("Our first services are on their way. Meanwhile, the shop is open.")}</p><a className="button button-dark" href="/">{t("Go to the shop")} <span>↗</span></a></div>
      ) : (
        <section className="services-browser">
          <NearMeBar note={t("Nearest first")} />
          <div className="category-row service-kinds" role="group" aria-label={t("Kinds of services")}>
            {chip("", "✳", t("All services"), all.length)}
            {kinds.map((type) => chip(type, serviceTypeIcon(type), t(type), all.filter((service) => service.serviceType === type).length))}
            {packages > 0 && chip("packages", "🎁", t("Packages"), packages)}
          </div>
          <div className="shop-filters" role="search">
            <label className="shop-search">
              <span className="visually-hidden">{t("Search services, places…")}</span>
              <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
              <input type="search" value={filters.q} onChange={(event) => change({ q: event.target.value })} placeholder={t("Search services, places…")} maxLength={60} enterKeyHint="search" />
              {filters.q && <button type="button" onClick={() => change({ q: "" })} aria-label={t("Clear search")}>×</button>}
            </label>
            {places.length > 1 && (
              <label className="shop-select">
                <span>{t("Place")}</span>
                <select value={place} onChange={(event) => change({ place: event.target.value })}>
                  <option value="">{t("Anywhere")}</option>
                  {places.map((name) => <option value={name} key={name}>{name}</option>)}
                </select>
              </label>
            )}
            <label className="shop-select">
              <span>{t("Price")}</span>
              <select value={band?.key ?? ""} onChange={(event) => change({ price: event.target.value })}>
                <option value="">{t("Any price")}</option>
                {priceBands.map((option) => (
                  <option value={option.key} key={option.key}>
                    {option.max === Infinity ? t("Over {price}", { price: price(option.min) }) : option.min === 0 ? t("Under {price}", { price: price(option.max) }) : `${price(option.min)} – ${price(option.max)}`}
                  </option>
                ))}
              </select>
            </label>
            {rated && (
              <label className="shop-select">
                <span>{t("Stars")}</span>
                <select value={goodOnly ? "4" : ""} onChange={(event) => change({ rating: event.target.value })}>
                  <option value="">{t("Any")}</option>
                  <option value="4">★ {t("4 and more")}</option>
                </select>
              </label>
            )}
            <label className="shop-select">
              <span>{t("Sort")}</span>
              <select value={filters.sort} onChange={(event) => change({ sort: event.target.value })}>
                <option value="">{t("Newest")}</option>
                <option value="price-asc">{t("Price: low to high")}</option>
                <option value="price-desc">{t("Price: high to low")}</option>
                {rated && <option value="rating">{t("Best rated")}</option>}
              </select>
            </label>
            {onSale > 0 && (
              <button type="button" className="sale-filter" aria-pressed={saleOnly} onClick={() => change({ sale: saleOnly ? "" : "1" })}>
                {t("On sale")} <small>{onSale}</small>{saleOnly && <span aria-hidden="true">×</span>}
              </button>
            )}
          </div>
          <p className="services-count" aria-live="polite">
            {shown.length === 1 ? t("1 service") : t("{count} services", { count: shown.length })}
            {filtering && <button type="button" className="text-button" onClick={() => change(noFilters)}>{t("Clear filters")}</button>}
          </p>
          {shown.length
            ? <div className="package-grid">{shown.map((service) => <ServiceCard service={service} key={service.id} />)}</div>
            : <div className="orders-empty"><h3>{t("Nothing matches.")}</h3><p>{t("Try another word or kind.")}</p><button type="button" className="button button-dark" onClick={() => change(noFilters)}>{t("Show all services")} <span>↺</span></button></div>}
        </section>
      )}
      <footer className="portal-footer"><a href="/">← {t("Back to the shop")}</a><span>Mesob · መሶብ</span></footer>
    </main>
  );
}
