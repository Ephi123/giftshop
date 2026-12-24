"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "../components/Preferences";
import { SellerCard } from "../components/Sellers";
import SiteHeader from "../components/SiteHeader";
import { readApiError } from "../components/form";
import { tKey, translator } from "../lib/i18n";
import type { Seller } from "../lib/sellers";
import MesobLoader from "../components/MesobLoader";

const amharic = translator("am");

/** /sellers: every shop and service business, with a search. */
export default function SellersBrowser() {
  const { t } = usePreferences();
  const [sellers, setSellers] = useState<Seller[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<"" | Seller["kind"]>("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch("/api/sellers");
      if (!response.ok) throw new Error(await readApiError(response, tKey("The shops could not be loaded.")));
      const value: unknown = await response.json();
      if (active) setSellers(Array.isArray(value) ? value as Seller[] : []);
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "The shops could not be loaded."); });
    return () => { active = false; };
  }, []);

  const all = sellers || [];
  const words = search.trim().toLowerCase().split(/\s+/).map((word) => word.replace(/^@+/, "")).filter(Boolean);
  const shown = all.filter((seller) => {
    const text = [seller.name, seller.username ? `@${seller.username} ${seller.username}` : "", seller.type, amharic(seller.type), seller.about].join(" ").toLowerCase();
    return (!kind || seller.kind === kind) && words.every((word) => text.includes(word));
  });
  const chip = (value: typeof kind, label: string) => (
    <button type="button" className={`category-chip${kind === value ? " active" : ""}`} aria-pressed={kind === value} onClick={() => setKind(value)}>
      {label} <small>{value ? all.filter((seller) => seller.kind === value).length : all.length}</small>
    </button>
  );

  return (
    <main className="portal-shell">
      <SiteHeader active="sellers" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("The people behind it")}</p>
        <h1>{t("Shops and services")}</h1>
        <p>{t("Open a shop's page to see everything it sells and buy from it.")}</p>
      </section>
      {error ? <p className="portal-error" role="alert">{t(error)}</p> : sellers === null ? (
        <div className="orders-empty"><MesobLoader /></div>
      ) : sellers.length === 0 ? (
        <div className="orders-empty"><span>🛍</span><h3>{t("No shops yet.")}</h3><p>{t("The first shops are on their way. Meanwhile, Mesob's own shop is open.")}</p><a className="button button-dark" href="/">{t("Go to the shop")} <span>↗</span></a></div>
      ) : (
        <section className="services-browser">
          <div className="category-row" role="group" aria-label={t("Shops and services")}>
            {chip("", t("All"))}
            {chip("shop", t("Shops"))}
            {chip("service", t("Services"))}
          </div>
          <div className="shop-filters" role="search">
            <label className="shop-search">
              <span className="visually-hidden">{t("Search shops and services")}</span>
              <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search shops, services or @username")} maxLength={60} enterKeyHint="search" />
              {search && <button type="button" onClick={() => setSearch("")} aria-label={t("Clear search")}>×</button>}
            </label>
          </div>
          {shown.length
            ? <div className="seller-grid">{shown.map((seller) => <SellerCard seller={seller} key={seller.id} />)}</div>
            : <div className="orders-empty"><h3>{t("Nothing matches.")}</h3><button type="button" className="button button-dark" onClick={() => { setSearch(""); setKind(""); }}>{t("Show all")} <span>↺</span></button></div>}
        </section>
      )}
      <footer className="portal-footer"><a href="/">← {t("Back to the shop")}</a><span>Mesob · መሶብ</span></footer>
    </main>
  );
}
