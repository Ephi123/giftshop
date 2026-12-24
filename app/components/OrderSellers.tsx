"use client";

import { type FormEvent, useState } from "react";
import { usePreferences } from "./Preferences";
import { readApiError } from "./form";
import { Stars } from "./ServiceRating";
import { reviewPhoto } from "./reviewPhoto";
import { sellerLink } from "../lib/sellers";
import { reportReasons, reviewPhotoLimit, trustLimits, type OrderSeller, type ReportReason } from "../lib/trust";

// On the customer's order: rate each shop owner's product once it is delivered, and report a
// shop owner or the service's owner if something went wrong. Mesob answers every report.

function RateProduct({ orderId, product }: { orderId: string; product: OrderSeller["products"][number] }) {
  const { t } = usePreferences();
  const [stars, setStars] = useState(product.stars ?? 0);
  const [text, setText] = useState(product.text ?? "");
  const [photos, setPhotos] = useState<string[]>(product.photos ?? []);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(Boolean(product.stars));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!stars) return setError("Choose from 1 to 5 stars.");
    setBusy(true);
    try {
      const response = await fetch("/api/shop-ratings", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, productId: product.productId, stars, text, photos }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Your rating could not be saved. Please try again."));
      setSaved(true);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your rating could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <li className="seller-rate">
        <span>{t(product.name)}</span>
        {saved
          ? <span><Stars count={stars} /> <button type="button" className="text-button" onClick={() => setOpen(true)}>{t("Change it")}</button></span>
          : <button type="button" className="button button-outline" onClick={() => setOpen(true)}>{t("Rate it")} <span>★</span></button>}
      </li>
    );
  }
  return (
    <li className="seller-rate open">
      <form onSubmit={(event) => void send(event)} noValidate>
        <fieldset>
          <legend>{t("How is {name}?", { name: t(product.name) })}</legend>
          <div className="rate-stars">
            {[1, 2, 3, 4, 5].map((value) => (
              <label key={value} className={value <= stars ? "on" : ""}>
                <input type="radio" name={`stars-${orderId}-${product.productId}`} value={value} checked={stars === value}
                  onChange={() => { setStars(value); setError(""); }} aria-label={t("{count} out of 5 stars", { count: value })} />
                <span aria-hidden="true">★</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field-label">{t("Say a few words (optional)")}
          <textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={trustLimits.review} rows={2} />
        </label>
        <div className="review-photos-pick">
          {photos.map((photo, index) => (
            <span key={index} className="review-photo-thumb">
              <img src={photo} alt={t("Your photo {number}", { number: index + 1 })} />
              <button type="button" aria-label={t("Remove this photo")} onClick={() => setPhotos(photos.filter((_, at) => at !== index))}>×</button>
            </span>
          ))}
          {photos.length < reviewPhotoLimit && (
            <label className="review-photo-add">
              <input type="file" accept="image/*" disabled={adding} onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                setAdding(true);
                setError("");
                void reviewPhoto(file).then((photo) => setPhotos((current) => [...current, photo].slice(0, reviewPhotoLimit)))
                  .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "A photo isn't valid. Choose another one."))
                  .finally(() => setAdding(false));
              }} />
              <span aria-hidden="true">📷</span> {adding ? t("Adding…") : t("Add a photo")}
            </label>
          )}
        </div>
        <small>{t("Customers see your stars, your words, your photos and your first name.")}</small>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <div className="seller-actions">
          <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Saving…") : t("Send my rating")}</button>
          <button type="button" className="text-button" onClick={() => setOpen(false)}>{t("Cancel")}</button>
        </div>
      </form>
    </li>
  );
}

function ReportSeller({ orderId, seller }: { orderId: string; seller: OrderSeller }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [sent, setSent] = useState(Boolean(seller.report));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!reason) return setError("Choose what went wrong.");
    if (details.trim().length < trustLimits.details.min) return setError("Tell Mesob what happened (10–1000 characters).");
    setBusy(true);
    try {
      const response = await fetch("/api/reports", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, ownerId: seller.ownerId, reason, details }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Your report could not be sent. Please try again."));
      setSent(true);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your report could not be sent. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    const report = seller.report;
    return report?.status === "closed"
      ? <p className="seller-report-answer">✓ {t("Mesob looked at your report: {note}", { note: report.note || "" })}</p>
      : <p className="seller-report-answer">⚑ {t("You reported {name}. Mesob is looking at it and will tell you what it did.", { name: seller.businessName })}</p>;
  }
  if (!open) {
    return <button type="button" className="text-button seller-report-open" onClick={() => setOpen(true)}>⚑ {t("Report a problem with {name}", { name: seller.businessName })}</button>;
  }
  return (
    <form className="seller-report" onSubmit={(event) => void send(event)} noValidate>
      <p className="eyebrow">{t("Report {name}", { name: seller.businessName })}</p>
      <label className="field-label">{t("What went wrong?")}
        <select value={reason} onChange={(event) => { setReason(event.target.value as ReportReason); setError(""); }}>
          <option value="">{t("Choose one")}</option>
          {reportReasons.map((item) => <option key={item.id} value={item.id}>{t(item.label)}</option>)}
        </select>
      </label>
      <label className="field-label">{t("What happened?")}
        <textarea value={details} onChange={(event) => { setDetails(event.target.value); setError(""); }} maxLength={trustLimits.details.max} rows={4}
          placeholder={t("Say what happened and when. Mesob reads every report.")} />
        <small>{details.trim().length}/{trustLimits.details.max}</small>
      </label>
      <small>{t("Only Mesob sees your report. Mesob may call you about it, and tells you what it did.")}</small>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <div className="seller-actions">
        <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Sending…") : t("Send report")}</button>
        <button type="button" className="text-button" onClick={() => setOpen(false)}>{t("Cancel")}</button>
      </div>
    </form>
  );
}

export default function OrderSellers({ orderId, sellers, delivered, placed }: { orderId: string; sellers: OrderSeller[]; delivered: boolean; placed: boolean }) {
  const { t } = usePreferences();
  if (!placed || sellers.length === 0) return null;
  return (
    <section className="order-sellers" aria-label={t("Sellers in this order")}>
      {sellers.map((seller) => (
        <div className="order-seller" key={`${seller.kind}-${seller.ownerId}`}>
          <p className="eyebrow">{seller.mesob ? t("From Mesob") : seller.kind === "shop" ? t("Sold by {name}", { name: seller.businessName }) : t("Service by {name}", { name: seller.businessName })}</p>
          {seller.pageId && <a className="order-seller-link" href={sellerLink(seller.pageId)}>{t("See everything from {name}", { name: seller.businessName })} →</a>}
          {seller.kind === "shop" && delivered && seller.products.length > 0 && (
            <ul className="seller-rates">{seller.products.map((product) => <RateProduct key={product.productId} orderId={orderId} product={product} />)}</ul>
          )}
          {seller.kind === "shop" && !delivered && <small>{t("You can rate it once it is delivered.")}</small>}
          {!seller.mesob && <ReportSeller orderId={orderId} seller={seller} />}
        </div>
      ))}
    </section>
  );
}
