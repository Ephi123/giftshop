"use client";

import { useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { saleIsOn, todayInEthiopia } from "../lib/holidaySale";
import type { HomeSaleChoice } from "../lib/ownSale";
import { defaultCustomLook, saleTemplates, type CustomLook, type SaleTemplate } from "../lib/saleTemplates";
import { sellerLink } from "../lib/sellers";
import SaleTemplatePicker from "./SaleTemplatePicker";

// Admin → Holiday sale: the shops' and services' own sales. Their prices change by themselves; the
// admin chooses which of them also show at the top of the home page, and in which template.

const showDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
const keyOf = (sale: HomeSaleChoice) => `${sale.kind}-${sale.ownerId}`;

export default function HomeSalesAdmin() {
  const [sales, setSales] = useState<HomeSaleChoice[] | null>(null);
  const [choosing, setChoosing] = useState<{ key: string; template: SaleTemplate; custom: CustomLook } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function send(init?: RequestInit) {
    const response = await fetch("/api/admin/home-sales", { cache: "no-store", headers: { "Content-Type": "application/json" }, ...init });
    if (!response.ok) throw new Error(await readApiError(response, "The sales could not be loaded or saved."));
    setSales(await response.json() as HomeSaleChoice[]);
  }
  const say = (cause: unknown) => setError(cause instanceof Error ? cause.message : "The sales could not be loaded or saved.");
  useEffect(() => { send().catch(say); }, []);

  async function change(method: "PUT" | "DELETE", sale: HomeSaleChoice, body: object, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await send({ method, body: JSON.stringify({ ownerId: sale.ownerId, kind: sale.kind, ...body }) });
      setChoosing(null);
      setNotice(message);
    } catch (cause) {
      say(cause);
    } finally {
      setBusy(false);
    }
  }

  const today = todayInEthiopia();
  return (
    <section className="product-editor shipping-editor home-sales-admin" aria-label="Shops' and services' sales">
      <p className="eyebrow">Shops and services</p>
      <h2>Owners&apos; sales on the home page</h2>
      <p className="shipping-note">Owners make their own sales, which show on their prices and pages right away. Nothing shows at the top of the home page until you choose it here. If an owner changes their sale, it leaves the home page until you choose it again.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {sales === null ? !error && <p>Loading…</p> : sales.length === 0 ? <p className="word-card-empty">No shop or service has a sale now or coming up.</p> : (
        <ul className="home-sales-list">
          {sales.map((sale) => {
            const open = choosing?.key === keyOf(sale) ? choosing : null;
            const on = saleIsOn(sale, today);
            return (
              <li key={keyOf(sale)} className={sale.look ? "on" : ""}>
                <div>
                  <b>{sale.kind === "shop" ? "🛍" : "🎀"} {sale.businessName}</b>
                  <span>{sale.name} · {sale.percent}% off {sale.items === null ? `all their ${sale.kind === "shop" ? "products" : "services"}` : `${sale.items} of their ${sale.kind === "shop" ? "products" : "services"}`}</span>
                  <small>{!sale.enabled ? "Stopped by the owner" : on ? `On now, until ${showDate(sale.endsOn)}` : `From ${showDate(sale.startsOn)} to ${showDate(sale.endsOn)}`}
                    {sale.look && ` · ${on ? "On the home page" : "Shows on the home page while it is on"} (${sale.look.template === "custom" ? "My own" : saleTemplates[sale.look.template].name} template)`}</small>
                </div>
                <span className="home-sales-actions">
                  <a className="text-button" href={sellerLink(sale.pageId)} target="_blank" rel="noreferrer">See their page</a>
                  {!open && <button type="button" className={`button ${sale.look ? "button-outline" : "button-dark"}`} onClick={() => { setNotice(""); setChoosing({ key: keyOf(sale), ...(sale.look ?? { template: "tilet", custom: defaultCustomLook }) }); }}>{sale.look ? "Change the template" : "Show on the home page"}</button>}
                  {sale.look && <button type="button" className="text-button" disabled={busy} onClick={() => void change("DELETE", sale, {}, `${sale.businessName}'s sale is off the home page. Their sale prices stay.`)}>Take off</button>}
                </span>
                {open && (
                  <div className="home-sales-template">
                    <SaleTemplatePicker look={open} wish={sale.businessName} percent={sale.percent} onChange={(look) => setChoosing({ ...open, ...look })} />
                    <button type="button" className="button button-dark" disabled={busy} onClick={() => void change("PUT", sale, { template: open.template, custom: open.custom }, on ? `${sale.businessName}'s sale shows at the top of the home page now.` : `${sale.businessName}'s sale will show at the top of the home page while it is on.`)}>{busy ? "Saving…" : sale.look ? "Save the template" : "Show on the home page"}</button>
                    <button type="button" className="text-button" onClick={() => setChoosing(null)}>Cancel</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
