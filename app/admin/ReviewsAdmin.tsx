"use client";

import { useEffect, useState } from "react";
import { readApiError } from "../components/form";

// Admin → Reviews: what buyers say about every product, with their photos. Hide a rude one
// (it leaves the product page and its average) or show it again.

type Review = { id: string; productId: string; productName: string; seller: string | null; stars: number; text: string; photos: string[]; name: string; hidden: boolean; ratedAt: string };
type Totals = { total: number; average: number | null; low: number; photos: number; hidden: number };
type Show = "all" | "low" | "photos" | "hidden";

const shows: { value: Show; label: string }[] = [
  { value: "all", label: "All" }, { value: "low", label: "1–2 stars" }, { value: "photos", label: "With photos" }, { value: "hidden", label: "Hidden" },
];
const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function ReviewsAdmin() {
  const [show, setShow] = useState<Show>("all");
  const [data, setData] = useState<{ totals: Totals; reviews: Review[] } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function load(which: Show) {
    const response = await fetch(`/api/admin/reviews?show=${which}`, { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The reviews could not be loaded."));
    setData(await response.json() as { totals: Totals; reviews: Review[] });
  }
  useEffect(() => {
    setError("");
    void load(show).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The reviews could not be loaded."));
  }, [show]);

  async function setHidden(review: Review, hidden: boolean) {
    setBusy(review.id);
    setError("");
    try {
      const response = await fetch(`/api/admin/reviews/${review.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hidden }) });
      if (!response.ok) throw new Error(await readApiError(response, "The review could not be changed."));
      await load(show);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The review could not be changed.");
    } finally {
      setBusy("");
    }
  }

  const totals = data?.totals;
  return (
    <section className="reviews-admin" aria-label="Reviews">
      {totals && (
        <div className="reviews-admin-totals">
          <p><strong>{totals.average ? `★ ${totals.average.toFixed(1)}` : "—"}</strong><span>Average</span></p>
          <p><strong>{totals.total.toLocaleString()}</strong><span>Reviews</span></p>
          <p><strong>{totals.photos.toLocaleString()}</strong><span>With photos</span></p>
          <p className={totals.low ? "warn" : ""}><strong>{totals.low.toLocaleString()}</strong><span>1–2 stars</span></p>
          <p><strong>{totals.hidden.toLocaleString()}</strong><span>Hidden</span></p>
        </div>
      )}
      <div className="reviews-admin-filter" role="group" aria-label="Show">
        {shows.map((option) => (
          <button key={option.value} type="button" className={show === option.value ? "active" : ""} aria-pressed={show === option.value} onClick={() => setShow(option.value)}>{option.label}</button>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!data ? !error && <p className="word-card-empty">Loading reviews…</p> : data.reviews.length === 0 ? (
        <p className="service-hint">{show === "all" ? "No reviews yet. Buyers can rate a product once their order is delivered." : "No reviews here."}</p>
      ) : (
        <ul className="reviews-admin-list">
          {data.reviews.map((review) => (
            <li key={review.id} className={review.hidden ? "hidden-review" : ""}>
              <div className="reviews-admin-head">
                <span className={`reviews-admin-stars s${review.stars}`} aria-label={`${review.stars} out of 5 stars`}>{"★".repeat(review.stars)}<i>{"★".repeat(5 - review.stars)}</i></span>
                <a href={`/product/${review.productId}#reviews`} target="_blank" rel="noopener noreferrer">{review.productName}</a>
                <small>{review.seller ? `Sold by ${review.seller}` : "Mesob"} · {review.name} · {when(review.ratedAt)}</small>
              </div>
              {review.text ? <p>{review.text}</p> : <p className="service-hint">Stars only, no words.</p>}
              {review.photos.length > 0 && (
                <div className="review-photos">
                  {review.photos.map((photo, at) => <a key={at} href={photo} target="_blank" rel="noopener noreferrer"><img src={photo} alt={`Photo ${at + 1} from ${review.name}`} loading="lazy" /></a>)}
                </div>
              )}
              <div className="reviews-admin-actions">
                {review.hidden && <span className="reviews-admin-tag">Hidden from customers</span>}
                <button type="button" className={review.hidden ? "button button-dark" : "text-button danger"} disabled={busy === review.id} onClick={() => void setHidden(review, !review.hidden)}>
                  {busy === review.id ? "Saving…" : review.hidden ? "Show it again" : "Hide it"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
