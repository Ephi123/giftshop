"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "./Preferences";
import { RegularPrice, SaleBadge } from "./SalePrice";
import { RatingMark } from "./ServiceRating";
import { usePricing } from "../lib/usePricing";
import { compareServiceTypes, serviceTypeIcon, servicesLink, type Service } from "../lib/services";

/** A service or service package, as a link to its page. */
export function ServiceCard({ service }: { service: Service }) {
  const { t } = usePreferences();
  const { price } = usePricing();
  return (
    <a className="package-card service-card" href={`/services/${service.id}`}>
      <div className="package-card-image">
        <img src={service.images[0]} alt="" loading="lazy" />
        <span className="product-tag">{service.includes.length > 0 ? `🎁 ${t("Package")}` : t(service.serviceType)}</span>
        <SaleBadge item={service} />
      </div>
      <div className="package-card-body">
        <h3>{service.name}</h3>
        <RatingMark rating={service.rating} />
        <p className="service-card-place">{service.businessName} · 📍 {service.region}, {service.city}</p>
        {service.includes.length > 0
          ? <ul className="package-contents">{service.includes.map((part) => <li key={part.id}>{part.name}</li>)}</ul>
          : <p className="package-card-description service-card-text">{service.description}</p>}
        <div className="package-price-row">
          <span className="package-price">{price(service.price)} <RegularPrice item={service} price={price} /></span>
          <span className="service-card-go">{t("Book it")} →</span>
        </div>
      </div>
    </a>
  );
}

/** On the shop's main page: the newest services, when there are any. */
export default function ServicesSection() {
  const { t, lang } = usePreferences();
  const [services, setServices] = useState<Service[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/services", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active && Array.isArray(value)) setServices(value as Service[]); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!services.length) return null;
  return (
    <section className="packages-section" id="services" aria-labelledby="services-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{t("A day to remember")}</p>
          <h2 id="services-title">{t("Services")}{lang === "en" && <> <em lang="am">አገልግሎቶች</em></>}</h2>
        </div>
        <div className="section-aside packages-aside">
          <p>{t("Book a spa day, a photo session and more, for yourself or someone you love. They get a flower with your message there.")}</p>
          <a className="button button-dark" href="/services">{t("See all services")} <span>→</span></a>
        </div>
      </div>
      <div className="category-row service-kinds">
        {[...new Set(services.map((service) => service.serviceType))].sort(compareServiceTypes).map((type) => (
          <a className="category-chip" href={servicesLink(type)} key={type}><span aria-hidden="true">{serviceTypeIcon(type)}</span> {t(type)}</a>
        ))}
      </div>
      <div className="package-grid">{services.slice(0, 4).map((service) => <ServiceCard service={service} key={service.id} />)}</div>
    </section>
  );
}
