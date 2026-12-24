"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "./Preferences";
import { RatingMark, ReviewList } from "./ServiceRating";
import type { ServiceRating } from "../lib/services";

/** On a shop owner's product: what buyers gave it, newest first. Nothing until someone rated it. */
export default function ProductReviews({ productId, rating }: { productId: string; rating?: { average: number; count: number } }) {
  const { t } = usePreferences();
  const [reviews, setReviews] = useState<ServiceRating[] | null>(null);
  useEffect(() => {
    if (!rating) return;
    let live = true;
    void fetch(`/api/shop-ratings?productId=${encodeURIComponent(productId)}`)
      .then((response) => (response.ok ? response.json() as Promise<ServiceRating[]> : []))
      .then((rows) => { if (live) setReviews(rows); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [productId, rating]);
  if (!rating || !reviews) return null;
  return (
    <section className="product-reviews" id="reviews" aria-label={t("What buyers say")}>
      <h2>{t("What buyers say")} <RatingMark rating={rating} /></h2>
      <ReviewList reviews={reviews} />
    </section>
  );
}
