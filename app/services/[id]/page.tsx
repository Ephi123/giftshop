"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { usePreferences } from "../../components/Preferences";
import ProductMedia from "../../components/ProductMedia";
import { RegularPrice, SaleBadge } from "../../components/SalePrice";
import { RatingMark, ReviewList } from "../../components/ServiceRating";
import SiteHeader from "../../components/SiteHeader";
import { Spinner, readApiError } from "../../components/form";
import {
  bookingStorageKey, checkBookingTime, clockLabel, firstBookingDay, lastBookingDay, mapsLink, readBookingDraft, startTimes, weekDays,
  type ServiceBookingDraft, type ServiceDetails,
} from "../../lib/services";
import {
  ProductStockLimitError, addProductToCart, cartStorageKey, defaultProductOptions, getProductStock, readCart, type Product,
} from "../../lib/shop";
import { saleDay } from "../../lib/holidaySale";
import { readPackageCart } from "../../lib/packages";
import { usePricing } from "../../lib/usePricing";

// One service: choose the day, the time, who it's for, and the flower (or another
// product) that goes with it. The rest is the shop's normal checkout.

export default function ServicePage() {
  const { t, lang } = usePreferences();
  const { price } = usePricing();
  const { id } = useParams<{ id: string }>();
  const [service, setService] = useState<ServiceDetails | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picture, setPicture] = useState(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [chosenProduct, setChosenProduct] = useState("");
  const [bagHasProducts, setBagHasProducts] = useState(false);
  const [forSelf, setForSelf] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch(`/api/services/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The services could not be loaded."));
      if (active) setService(await response.json() as ServiceDetails);
    })().catch((cause: unknown) => {
      if (active) setLoadError(cause instanceof Error ? cause.message : "The services could not be loaded.");
    });
    fetch("/api/products")
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active && Array.isArray(value)) setProducts(value as Product[]); })
      .catch(() => undefined);
    try {
      setBagHasProducts(Object.keys(readCart()).length + readPackageCart().length > 0);
    } catch {
      // Without a readable bag they choose a product here.
    }
    const draft = readBookingDraft();
    if (draft?.service.id === id) {
      setDate(draft.date);
      setTime(draft.time);
      setForSelf(draft.forSelf);
    }
    return () => { active = false; };
  }, [id]);

  // Flowers first: that is what most people send along.
  const offered = useMemo(() => products
    .filter((product) => getProductStock(product) > 0 && product.saleUnit !== "kg")
    .sort((a, b) => Number(b.category === "Flowers") - Number(a.category === "Flowers"))
    .slice(0, 16), [products]);

  const times = service ? startTimes(service) : [];
  const dateProblem = service && date ? checkBookingTime(service, date, time || times[0]) : "";

  function book() {
    if (!service) return;
    setError("");
    const problem = checkBookingTime(service, date, time);
    if (problem) return setError(problem);
    const product = products.find((item) => item.id === chosenProduct);
    if (!product && !bagHasProducts) return setError("Choose a flower or another gift to go with the service.");
    setSaving(true);
    try {
      if (product) {
        window.localStorage.setItem(cartStorageKey, JSON.stringify(addProductToCart(readCart(), product, defaultProductOptions(product))));
      }
      const draft: ServiceBookingDraft = {
        service: {
          id: service.id, name: service.name, price: service.price, regularPrice: service.regularPrice, businessName: service.businessName,
          addressLine1: service.addressLine1, city: service.city, region: service.region,
          latitude: service.latitude, longitude: service.longitude,
        },
        date, time, forSelf,
      };
      window.localStorage.setItem(bookingStorageKey, JSON.stringify(draft));
      window.location.assign("/?checkout=1");
    } catch (cause) {
      setSaving(false);
      setError(cause instanceof ProductStockLimitError ? cause.translated(t) : "Your browser couldn't save this selection.");
    }
  }

  if (!service) {
    return (
      <main className="portal-shell">
        <SiteHeader active="services" />
        <div className="orders-empty service-missing">
          {loadError ? <><h1>{t(loadError)}</h1><a className="button button-dark" href="/services">{t("See all services")} <span>→</span></a></> : <><Spinner /><p>{t("Loading…")}</p></>}
        </div>
      </main>
    );
  }

  const openDays = service.openDays.length === 7 ? t("Every day") : service.openDays.map((day) => t(weekDays[day])).join(", ");
  return (
    <main className="portal-shell">
      <SiteHeader active="services" />
      <section className="service-page">
        <div className="service-about">
          <a className="text-button" href="/services">← {t("All services")}</a>
          <div className="service-photo"><img src={service.images[picture] || service.images[0]} alt={service.name} /></div>
          {service.images.length > 1 && (
            <div className="service-thumbs">
              {service.images.map((image, index) => (
                <button type="button" key={index} className={picture === index ? "selected" : ""} aria-label={t("Photo {number}", { number: index + 1 })} aria-pressed={picture === index} onClick={() => setPicture(index)}><img src={image} alt="" /></button>
              ))}
            </div>
          )}
          <p className="eyebrow">{service.includes.length > 0 ? `🎁 ${t("Package")} · ` : ""}{t(service.serviceType)}</p>
          <h1>{service.name}</h1>
          <RatingMark rating={service.rating} />
          <p className="service-price">{price(service.price)} <RegularPrice item={service} price={price} /> <SaleBadge item={service} /></p>
          {service.sale && <p className="service-sale-note">🎉 {t("{sale}: book until {date} for this price.", {
            sale: lang === "am" && service.sale.nameAm ? service.sale.nameAm : t(service.sale.name), date: saleDay(service.sale.endsOn, lang),
          })}</p>}
          {service.includes.length > 0 && <ul className="package-contents">{service.includes.map((part) => <li key={part.id}>{part.name}</li>)}</ul>}
          <p className="service-description">{service.description}</p>
          <dl className="service-facts">
            <div><dt>{t("By")}</dt><dd>{service.businessName}</dd></div>
            <div><dt>{t("Where")}</dt><dd>{service.addressLine1}, {service.region}, {service.city} <a className="map-link" href={mapsLink(service)} target="_blank" rel="noreferrer">📍 {t("Map")}</a></dd></div>
            <div><dt>{t("Open")}</dt><dd>{openDays}, {clockLabel(service.openFrom, lang)} – {clockLabel(service.openTo, lang)}</dd></div>
            {service.durationMinutes && <div><dt>{t("Takes")}</dt><dd>{t("{minutes} minutes", { minutes: service.durationMinutes })}</dd></div>}
          </dl>
          {service.reviews.length > 0 && <>
            <h2 className="service-reviews-title">{t("What people say")}</h2>
            <ReviewList reviews={service.reviews} />
          </>}
        </div>

        <form className="service-booking" noValidate onSubmit={(event) => { event.preventDefault(); book(); }}>
          <h2>{t("Book it")}</h2>
          <fieldset>
            <legend>{t("Who is it for?")}</legend>
            <div className="service-who">
              <button type="button" className={!forSelf ? "selected" : ""} aria-pressed={!forSelf} onClick={() => setForSelf(false)}>💝 {t("Someone I love")}</button>
              <button type="button" className={forSelf ? "selected" : ""} aria-pressed={forSelf} onClick={() => setForSelf(true)}>🙂 {t("Me")}</button>
            </div>
          </fieldset>
          <fieldset>
            <legend>{t("When?")}</legend>
            <div className="form-pair">
              <label className="field-label">{t("Date")}
                <input type="date" value={date} min={firstBookingDay()} max={lastBookingDay()} onChange={(event) => setDate(event.target.value)} aria-invalid={dateProblem ? true : undefined} />
              </label>
              <label className="field-label">{t("Time")}
                <select value={time} onChange={(event) => setTime(event.target.value)}>
                  <option value="">{t("Choose a time")}</option>
                  {times.map((value) => <option value={value} key={value}>{clockLabel(value, lang)}</option>)}
                </select>
              </label>
            </div>
            {dateProblem && <p className="field-error" role="alert">{t(dateProblem)}</p>}
          </fieldset>
          <fieldset>
            <legend>{t("A flower or gift to go with it")}</legend>
            <p className="service-hint">{bagHasProducts
              ? t("What is already in your bag goes with it. You can add one more.")
              : t("They get it at the service, with a QR card that plays your video or voice message.")}</p>
            <div className="service-products" role="group" aria-label={t("A flower or gift to go with it")}>
              {offered.map((product) => (
                <button type="button" key={product.id} className={chosenProduct === product.id ? "selected" : ""} aria-pressed={chosenProduct === product.id} onClick={() => setChosenProduct((current) => (current === product.id ? "" : product.id))}>
                  <ProductMedia src={product.image} alt="" loading="lazy" />
                  <span>{t(product.name)}</span><b>{price(product.price)}</b>
                </button>
              ))}
            </div>
          </fieldset>
          {error && <p className="form-error form-error-banner" role="alert">{t(error)}</p>}
          <button type="submit" className="button button-dark" disabled={saving}>{t("Continue to your bag")} <span>→</span></button>
          <p className="service-hint">{forSelf
            ? t("Next: pay. We then text you your service code.")
            : t("Next: their name and phone, your message, and payment. We then text them the place, the time and their service code.")}</p>
        </form>
      </section>
      <footer className="portal-footer"><a href="/services">← {t("All services")}</a><span>Mesbo · መስቦ</span></footer>
    </main>
  );
}
