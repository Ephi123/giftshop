"use client";

import { type FormEvent, useState } from "react";
import { usePreferences } from "./Preferences";
import { readApiError } from "./form";
import { tKey } from "../lib/i18n";
import { serviceLimits, type ServiceRating } from "../lib/services";

/** "★ 4.8 (12)": what people who had a service gave it. Nothing until someone rated it. */
export function RatingMark({ rating }: { rating?: { average: number; count: number } }) {
  const { t } = usePreferences();
  if (!rating) return null;
  return (
    <span className="rating-mark" role="img" aria-label={t("{average} out of 5 stars, from {count} ratings", { average: rating.average, count: rating.count })}>
      <b aria-hidden="true">★</b> {rating.average.toFixed(1)} <small>({rating.count})</small>
    </span>
  );
}

export function Stars({ count }: { count: number }) {
  const { t } = usePreferences();
  return <span className="stars" role="img" aria-label={t("{count} out of 5 stars", { count })}>{"★".repeat(count)}<i>{"★".repeat(5 - count)}</i></span>;
}

export function ReviewList({ reviews }: { reviews: ServiceRating[] }) {
  const { t, lang } = usePreferences();
  return (
    <ul className="service-reviews">
      {reviews.map((review, index) => (
        <li key={index}>
          <div><Stars count={review.stars} /><b>{review.name}</b><small>{new Date(review.ratedAt).toLocaleDateString(lang === "am" ? "am-ET" : "en-GB", { day: "numeric", month: "short", year: "numeric" })}</small></div>
          {review.text && <p>{review.text}</p>}
          {review.photos && review.photos.length > 0 && (
            <div className="review-photos">
              {review.photos.map((photo, at) => (
                <a key={at} href={photo} target="_blank" rel="noopener noreferrer"><img src={photo} alt={t("Photo from {name}", { name: review.name })} loading="lazy" /></a>
              ))}
            </div>
          )}
        </li>
      ))}
      {reviews.length === 0 && <li>{t("No ratings yet.")}</li>}
    </ul>
  );
}

const starWords = [tKey("Very bad"), tKey("Not good"), tKey("It was okay"), tKey("Good"), tKey("Wonderful!")];

/** On the page from the SMS: the person who had the service gives it stars, and can change them later. */
export function RateService({ code, token, stars: given, text: written }: { code: string; token: string; stars: number | null; text: string }) {
  const { t } = usePreferences();
  const [stars, setStars] = useState(given ?? 0);
  const [text, setText] = useState(written);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(given !== null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!stars) return setError("Choose from 1 to 5 stars.");
    setBusy(true);
    try {
      const response = await fetch("/api/service-rating", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, token, stars, text }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Your rating could not be saved. Please try again."));
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your rating could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (saved) {
    return (
      <div className="rate-service" role="status">
        <Stars count={stars} />
        <b>{t("Thank you for your rating!")}</b>
        <button type="button" className="text-button" onClick={() => setSaved(false)}>{t("Change it")}</button>
      </div>
    );
  }
  return (
    <form className="rate-service" onSubmit={(event) => void send(event)} noValidate>
      <fieldset>
        <legend>{t("How was it?")}</legend>
        <div className="rate-stars">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className={value <= stars ? "on" : ""}>
              <input type="radio" name="stars" value={value} checked={stars === value} onChange={() => { setStars(value); setError(""); }} aria-label={t("{count} out of 5 stars", { count: value })} />
              <span aria-hidden="true">★</span>
            </label>
          ))}
        </div>
        <p aria-live="polite">{stars ? t(starWords[stars - 1]) : t("Tap a star")}</p>
      </fieldset>
      <label className="field-label">{t("Say a few words (optional)")}
        <textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={serviceLimits.review} rows={3} placeholder={t("What did you like?")} />
      </label>
      <small>{t("Customers see your stars, your words and your first name.")}</small>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Saving…") : t("Send my rating")} <span>★</span></button>
    </form>
  );
}
