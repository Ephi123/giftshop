"use client";

import { useState } from "react";
import PackageForm from "../components/PackageForm";
import { usePreferences } from "../components/Preferences";
import ProductMedia from "../components/ProductMedia";
import { readApiError } from "../components/form";
import type { OwnerPackage } from "../lib/packages";
import { formatPrice, type Product } from "../lib/shop";
import { formatQuantity } from "../lib/units";

const address = "/api/shop-owner/packages";

/** My shop → Packages: the owner's products mixed into packages with one price. Mesob checks each one. */
export default function PackagesView({ packages, products, papersOk, onDone }: {
  packages: OwnerPackage[];
  /** The owner's products customers can buy now: only those go into a package. */
  products: Product[];
  papersOk: boolean;
  onDone: (message: string) => void;
}) {
  const { t } = usePreferences();
  const [form, setForm] = useState<{ editing: OwnerPackage | null } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  function open(editing: OwnerPackage | null) {
    setForm({ editing });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function change(pkg: OwnerPackage, init: RequestInit, message: string) {
    setError("");
    setBusy(pkg.id);
    try {
      const response = await fetch(`${address}/${pkg.id}`, { ...init, headers: { "Content-Type": "application/json" } });
      if (!response.ok) throw new Error(await readApiError(response, "The package could not be saved."));
      onDone(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The package could not be saved.");
    } finally {
      setBusy("");
    }
  }

  if (form) {
    return (
      <PackageForm
        key={form.editing?.id || "new"}
        address={address}
        editing={form.editing}
        shown={form.editing?.ownerActive}
        products={products}
        hint={t("Mesob checks every package before customers see it, and again after you change it.")}
        onSaved={() => { setForm(null); onDone(t("Saved. Mesob checks it before customers see it.")); }}
        onCancel={() => setForm(null)}
      />
    );
  }

  return (
    <>
      <div className="service-add">
        <button type="button" className="button button-dark" disabled={!papersOk || !products.length} onClick={() => open(null)}>{t("Make a package")} <span>+</span></button>
        <small>{products.length
          ? t("Mix your products into a package with one price. You get the package's price for every one sold.")
          : t("You can make packages once Mesob has approved a product of yours and it is shown to customers.")}</small>
      </div>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      {packages.length === 0
        ? <div className="orders-empty"><span>🧺</span><h3>{t("No packages yet.")}</h3><p>{t("For example, coffee, a jebena and cups together for a little less.")}</p></div>
        : <div className="owner-services shop-owner-products">{packages.map((pkg) => {
          const missing = pkg.items.filter((item) => !item.available);
          const shown = pkg.review === "approved" && pkg.ownerActive && papersOk && !missing.length;
          return (
            <article key={pkg.id}>
              {pkg.image ? <ProductMedia src={pkg.image} alt="" loading="lazy" /> : <span aria-hidden="true">🧺</span>}
              <div>
                <h3>{pkg.name}</h3>
                <p>{t("You get")} <b>{formatPrice(pkg.price)}</b>{pkg.orderCount ? ` · ${t("{count} sold", { count: pkg.orderCount })}` : ""}</p>
                <p>{pkg.items.map((item) => `${formatQuantity(item.quantity, item.unit)} ${t(item.name)}`).join(" · ")}</p>
                <small className={shown ? "on" : "off"}>
                  {pkg.review === "waiting" ? `⏳ ${t("Waiting for Mesob's approval")}`
                    : pkg.review === "not-approved" ? `✗ ${t("Not approved: {reason}", { reason: pkg.reviewNote || "" })}`
                    : !pkg.ownerActive ? t("Not shown to customers")
                    : !papersOk ? `⏳ ${t("Approved: for sale once Mesob checks your papers")}`
                    : missing.length ? t("Can't be bought now: {names} is sold out or not shown.", { names: missing.map((item) => t(item.name)).join(", ") })
                    : t("Customers can buy it")}
                </small>
              </div>
              <span className="owner-service-actions">
                <button type="button" className="button button-outline" onClick={() => open(pkg)}>{t("Edit")}</button>
                <button type="button" className="text-button" disabled={busy === pkg.id} onClick={() => void change(pkg, { method: "PATCH", body: JSON.stringify({ active: !pkg.ownerActive }) }, pkg.ownerActive ? t("{name} is hidden from customers.", { name: pkg.name }) : t("{name} is shown again.", { name: pkg.name }))}>
                  {pkg.ownerActive ? t("Hide") : t("Show")}
                </button>
                <button type="button" className="text-button" disabled={busy === pkg.id} onClick={() => {
                  if (window.confirm(t("Delete {name}? Orders you already have stay.", { name: pkg.name }))) void change(pkg, { method: "DELETE" }, t("{name} is deleted.", { name: pkg.name }));
                }}>{t("Delete")}</button>
              </span>
            </article>
          );
        })}</div>}
    </>
  );
}
