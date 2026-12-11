"use client";

import { usePreferences } from "./Preferences";

type Priced = { price: number; regularPrice?: number };

const isReduced = (item: Priced): item is Priced & { regularPrice: number } => item.regularPrice !== undefined && item.regularPrice > item.price;

/** The usual price, crossed out, during a holiday sale. */
export function RegularPrice({ item, price }: { item: Priced; price: (amountEtb: number) => string }) {
  const { t } = usePreferences();
  if (!isReduced(item)) return null;
  return <s className="regular-price"><span className="visually-hidden">{t("Usual price:")} </span>{price(item.regularPrice)}</s>;
}

/** "20% off" during a holiday sale. */
export function SaleBadge({ item }: { item: Priced }) {
  const { t } = usePreferences();
  if (!isReduced(item)) return null;
  return <span className="sale-badge">{t("{percent}% off", { percent: Math.round((1 - item.price / item.regularPrice) * 100) })}</span>;
}
