"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { usePreferences } from "../../components/Preferences";
import DateField from "../../components/DateField";
import { isVideoSource } from "../../lib/productMedia";
import ProductMedia from "../../components/ProductMedia";
import { RegularPrice, SaleBadge } from "../../components/SalePrice";
import { RatingMark, ReviewList } from "../../components/ServiceRating";
import ShareButton from "../../components/ShareButton";
import SiteHeader from "../../components/SiteHeader";
import { readApiError } from "../../components/form";
import {
  bookingStorageKey, checkBookingTime, clockLabel, firstBookingDay, lastBookingDay, mapsLink, readBookingDraft, startTimes, weekDays,
  type ServiceBookingDraft, type ServiceDetails,
} from "../../lib/services";
import {
  ProductStockLimitError, addProductToCart, cartStorageKey, defaultProductOptions, getProductStock, readCart, type Product,
} from "../../lib/shop";
import { sellerLink } from "../../lib/sellers";
import { saleDay } from "../../lib/holidaySale";
import { readPackageCart } from "../../lib/packages";
import { usePricing } from "../../lib/usePricing";
import MesobLoader from "../../components/MesobLoader";

// One service: choose the day, the time, who it's for, and, if they like, gifts its owner
// offers with it. The rest is the shop's normal checkout.

export default function ServiceView() {
  const { t, lang, calendar } = usePreferences();
  const { price } = usePricing();
  const { id } = useParams<{ id: string }>();
  const [service, setService] = useState<ServiceDetails | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picture, setPicture] = useState(0);
  const [products, setProducts] = useState<Product[]>([]);
  // The offered gifts picked here; the ones already in the bag start picked.
  const [chosen, setChosen] = useState<string[]>([]);
  const [inBag, setInBag] = useState<string[]>([]);
  // Something in the bag that doesn't go with this service.
  const [bagHasOthers, setBagHasOthers] = useState(false);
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
    const draft = readBookingDraft();
    if (draft?.service.id === id) {
      setDate(draft.date);
      setTime(draft.time);
      setForSelf(draft.forSelf);
    }
    return () => { active = false; };
  }, [id]);

  // Only what the owner offers with this service, in their order, while in stock.
  const offered = useMemo(() => (service?.productIds || []).flatMap((productId) => {
    const product = products.find((item) => item.id === productId);
    return product && getProductStock(product) > 0 ? [product] : [];
  }), [products, service]);

  useEffect(() => {
    if (!service) return;
    try {
      const lines = Object.values(readCart());
      const bagged = [...new Set(lines.map((line) => line.productId).filter((productId) => service.productIds.includes(productId)))];
      setInBag(bagged);
      setChosen(bagged);
      setBagHasOthers(lines.some((line) => !service.productIds.includes(line.productId)) || readPackageCart().length > 0);
    } catch {
      // Without a readable bag they choose here.
    }
  }, [service]);

  const times = service ? startTimes(service) : [];
  const dateProblem = service && date ? checkBookingTime(service, date, time || times[0]) : "";

  function book() {
    if (!service) return;
    setError("");
    const problem = checkBookingTime(service, date, time);
    if (problem) return setError(problem);
    setSaving(true);
    try {
      // The bag holds exactly the offered gifts picked here: added, or taken out again.
      let cart = Object.fromEntries(Object.entries(readCart()).filter(([, line]) => !service.productIds.includes(line.productId) || chosen.includes(line.productId)));
      for (const product of offered) {
        if (chosen.includes(product.id) && !inBag.includes(product.id)) cart = addProductToCart(cart, product, defaultProductOptions(product));
      }
      window.localStorage.setItem(cartStorageKey, JSON.stringify(cart));
      const draft: ServiceBookingDraft = {
        service: {
          id: service.id, name: service.name, price: service.price, regularPrice: service.regularPrice, businessName: service.businessName,
          addressLine1: service.addressLine1, city: service.city, region: service.region,
          latitude: service.latitude, longitude: service.longitude, productIds: service.productIds, ...(service.sellerId ? { sellerId: service.sellerId } : {}),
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
          {loadError ? <><h1>{t(loadError)}</h1><a className="button button-dark" href="/services">{t("See all services")} <span>→</span></a></> : <MesobLoader />}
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
          <div className="service-photo"><ProductMedia src={service.images[picture] || service.images[0]} alt={service.name} video="controls" /></div>
          {service.images.length > 1 && (
            <div className="service-thumbs">
              {service.images.map((image, index) => (
                <button type="button" key={index} className={picture === index ? "selected" : ""} aria-label={t("Photo {number}", { number: index + 1 })} aria-pressed={picture === index} onClick={() => setPicture(index)}><ProductMedia src={image} alt="" />{isVideoSource(image) && <i className="thumb-play" aria-hidden="true">▶</i>}</button>
              ))}
            </div>
          )}
          <p className="eyebrow">{service.includes.length > 0 ? `🎁 ${t("Package")} · ` : ""}{t(service.serviceType)}</p>
          <h1>{service.name}</h1>
          <RatingMark rating={service.rating} />
          <p className="service-price">{price(service.price)} <RegularPrice item={service} price={price} /> <SaleBadge item={service} /></p>
          <ShareButton kind="service" id={service.id} name={service.name} price={price(service.price)} />
          {service.sale && <p className="service-sale-note">🎉 {t("{sale}: book until {date} for this price.", {
            sale: lang === "am" && service.sale.nameAm ? service.sale.nameAm : t(service.sale.name), date: saleDay(service.sale.endsOn, lang, calendar),
          })}</p>}
          {service.includes.length > 0 && <ul className="package-contents">{service.includes.map((part) => <li key={part.id}>{part.name}</li>)}</ul>}
          <p className="service-description">{service.description}</p>
          <dl className="service-facts">
            <div><dt>{t("By")}</dt><dd>{service.sellerId ? <a href={sellerLink(service.sellerId)}>{service.businessName}</a> : service.businessName}</dd></div>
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
              <DateField label={t("Date")} value={date} min={firstBookingDay()} max={lastBookingDay()} onChange={setDate} invalid={Boolean(dateProblem)} />
              <label className="field-label">{t("Time")}
                <select value={time} onChange={(event) => setTime(event.target.value)}>
                  <option value="">{t("Choose a time")}</option>
                  {times.map((value) => <option value={value} key={value}>{clockLabel(value, lang)}</option>)}
                </select>
              </label>
            </div>
            {dateProblem && <p className="field-error" role="alert">{t(dateProblem)}</p>}
          </fieldset>
          {offered.length > 0 && (
            <fieldset>
              <legend>{t("Add a gift with it")} <span className="optional-tag">{t("OPTIONAL")}</span></legend>
              <p className="service-hint">{forSelf
                ? t("Ready for you at the service. Skip it if you only want the service.")
                : t("They get it at the service, with a QR card for your video or voice message. Skip it if you only want to book the service.")}</p>
              <div className="service-products" role="group" aria-label={t("Add a gift with it")}>
                {offered.map((product) => {
                  const picked = chosen.includes(product.id);
                  return (
                    <button type="button" key={product.id} className={picked ? "selected" : ""} aria-pressed={picked} onClick={() => setChosen((current) => (picked ? current.filter((value) => value !== product.id) : [...current, product.id]))}>
                      <ProductMedia src={product.image} alt="" loading="lazy" />
                      <span>{t(product.name)}</span><b>{price(product.price)}</b>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
          {bagHasOthers && <p className="service-hint service-bag-note">{t("Your bag also has gifts that don't go with this service. Order them on their own: you'll be asked to remove them before paying for this booking.")}</p>}
          {error && <p className="form-error form-error-banner" role="alert">{t(error)}</p>}
          <p className="service-booking-total"><span>{t("Total")}</span><b>{price(service.price + offered.filter((product) => chosen.includes(product.id)).reduce((sum, product) => sum + product.price, 0))}</b></p>
          <button type="submit" className="button button-dark" disabled={saving}>{t("Continue to your bag")} <span>→</span></button>
          <p className="service-hint">{forSelf
            ? t("Next: pay. We then text you your service code.")
            : chosen.length ? t("Next: their name and phone, your message, and payment. We then text them the place, the time and their service code.")
              : t("Next: their name and phone, and payment. We then text them the place, the time and their service code.")}</p>
        </form>
      </section>
      <footer className="portal-footer"><a href="/services">← {t("All services")}</a><span>Mesob · መሶብ</span></footer>
    </main>
  );
}
