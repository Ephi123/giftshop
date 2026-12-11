"use client";

import { useEffect, useMemo, useState } from "react";
import { usePreferences } from "../components/Preferences";
import { ServiceCard } from "../components/ServicesSection";
import SiteHeader from "../components/SiteHeader";
import { Spinner, readApiError } from "../components/form";
import type { Service } from "../lib/services";

/** /services: every service and service package, with search and filters. */
export default function ServicesBrowser() {
  const { t } = usePreferences();
  const [services, setServices] = useState<Service[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");

  useEffect(() => {
    let active = true;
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

  const types = useMemo(() => [...new Set((services || []).map((service) => service.serviceType))].sort(), [services]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (services || []).filter((service) => {
    if (type === "packages" ? !service.includes.length : type && service.serviceType !== type) return false;
    const text = [service.name, service.description, service.businessName, service.serviceType, t(service.serviceType), service.city, service.region, service.addressLine1, ...service.includes.map((part) => part.name)].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });

  return (
    <main className="portal-shell">
      <SiteHeader active="services" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("A day to remember")}</p>
        <h1>{t("Give them")}<br /><em>{t("time for themselves.")}</em></h1>
        <p>{t("Choose a service and a date, and add a flower. We text them the place, the time and their service code.")}</p>
      </section>
      {error ? <p className="portal-error" role="alert">{t(error)}</p> : services === null ? (
        <div className="orders-empty"><Spinner /><p>{t("Loading…")}</p></div>
      ) : services.length === 0 ? (
        <div className="orders-empty"><span>♡</span><h3>{t("No services yet.")}</h3><p>{t("Our first services are on their way. Meanwhile, the shop is open.")}</p><a className="button button-dark" href="/">{t("Go to the shop")} <span>↗</span></a></div>
      ) : (
        <section className="services-browser">
          <div className="services-filter">
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search services, places…")} aria-label={t("Search services, places…")} />
            <select value={type} onChange={(event) => setType(event.target.value)} aria-label={t("Kind of service")}>
              <option value="">{t("Every kind")}</option>
              {services.some((service) => service.includes.length > 0) && <option value="packages">🎁 {t("Packages")}</option>}
              {types.map((name) => <option value={name} key={name}>{t(name)}</option>)}
            </select>
          </div>
          {shown.length
            ? <div className="package-grid">{shown.map((service) => <ServiceCard service={service} key={service.id} />)}</div>
            : <div className="orders-empty"><h3>{t("Nothing matches.")}</h3><p>{t("Try another word or kind.")}</p></div>}
        </section>
      )}
      <footer className="portal-footer"><a href="/">← {t("Back to the shop")}</a><span>Mesbo · መስቦ</span></footer>
    </main>
  );
}
