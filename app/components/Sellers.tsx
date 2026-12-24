"use client";

import { useEffect, useState } from "react";
import { sellerLink, type Seller } from "../lib/sellers";
import { serviceTypeIcon } from "../lib/services";
import { usePreferences } from "./Preferences";
import { RatingMark } from "./ServiceRating";

/** The seller's picture, or the first letter of their name. */
export function SellerPhoto({ name, photo }: { name: string; photo: string | null }) {
  return (
    <span className="seller-photo" aria-hidden="true">
      {photo ? <img src={photo} alt="" /> : name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

type Shown = Pick<Seller, "kind" | "name" | "type" | "about" | "photo" | "cover"> & Partial<Pick<Seller, "rating" | "items" | "username">>;

/** The top of a seller's page: background, picture, name and description. */
export function SellerHeader({ seller, preview = false }: { seller: Shown; preview?: boolean }) {
  const { t } = usePreferences();
  const Name = preview ? "h3" : "h1";
  return (
    <section className="seller-header">
      <div className="seller-cover">{seller.cover && <img src={seller.cover} alt="" />}</div>
      <div className="seller-identity">
        <SellerPhoto name={seller.name} photo={seller.photo} />
        <div>
          <Name>{seller.name}</Name>
          {seller.username && <p className="seller-username">@{seller.username}</p>}
          <p>
            <span>{seller.kind === "service" ? serviceTypeIcon(seller.type) : "🛍"} {t(seller.type)}</span>
            {seller.rating && <RatingMark rating={seller.rating} />}
            {seller.items !== undefined && <span>{itemCount(seller.kind, seller.items, t)}</span>}
          </p>
        </div>
      </div>
      {seller.about && <p className="seller-about">{seller.about}</p>}
    </section>
  );
}

function itemCount(kind: Seller["kind"], count: number, t: (text: string, values?: Record<string, string | number>) => string) {
  if (kind === "shop") return count === 1 ? t("1 product") : t("{count} products", { count });
  return count === 1 ? t("1 service") : t("{count} services", { count });
}

/** A seller in a list, as a link to their page. */
export function SellerCard({ seller }: { seller: Seller }) {
  const { t } = usePreferences();
  return (
    <a className="seller-card" href={sellerLink(seller.id, seller.username)}>
      <div className="seller-cover">{seller.cover && <img src={seller.cover} alt="" loading="lazy" />}</div>
      <SellerPhoto name={seller.name} photo={seller.photo} />
      <div className="seller-card-body">
        <h3>{seller.name}</h3>
        {seller.username && <span className="seller-username">@{seller.username}</span>}
        <p>{t(seller.type)} · {itemCount(seller.kind, seller.items, t)}</p>
        {seller.rating && <RatingMark rating={seller.rating} />}
        {seller.about && <small>{seller.about}</small>}
      </div>
    </a>
  );
}

/** On the shop's main page: the shops and service businesses, when there are any. */
export default function SellersSection() {
  const { t } = usePreferences();
  const [sellers, setSellers] = useState<Seller[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/api/sellers")
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (active && Array.isArray(value)) setSellers(value as Seller[]); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  if (!sellers.length) return null;
  return (
    <section className="packages-section" id="sellers" aria-labelledby="sellers-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{t("The people behind it")}</p>
          <h2 id="sellers-title">{t("Shops and services")}</h2>
        </div>
        <div className="section-aside packages-aside">
          <p>{t("Open a shop's page to see everything it sells and buy from it.")}</p>
          <a className="button button-dark" href="/sellers">{t("See all shops")} <span>→</span></a>
        </div>
      </div>
      <div className="seller-grid">{sellers.slice(0, 4).map((seller) => <SellerCard seller={seller} key={seller.id} />)}</div>
    </section>
  );
}
