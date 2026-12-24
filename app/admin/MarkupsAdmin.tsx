"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { markupLimit, withMarkup, type Markups } from "../lib/markups";
import { formatPrice } from "../lib/shop";

// Admin → Charges & shipping: Mesob's percent on top of shop owners' and service owners' prices.

export default function MarkupsAdmin() {
  const [saved, setSaved] = useState<Markups | null>(null);
  const [form, setForm] = useState({ shopPercent: "", servicePercent: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void fetch("/api/admin/markups", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(await readApiError(response, "Mesob's percents could not be loaded."));
      const loaded = await response.json() as Markups;
      setSaved(loaded);
      setForm({ shopPercent: String(loaded.shopPercent), servicePercent: String(loaded.servicePercent) });
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Mesob's percents could not be loaded."));
  }, []);

  const same = saved !== null && Number(form.shopPercent) === saved.shopPercent && Number(form.servicePercent) === saved.servicePercent;
  const example = (percent: string) => {
    const value = Number(percent);
    return Number.isFinite(value) && value >= 0 ? `An owner's 1,000 birr shows as ${formatPrice(withMarkup(1000, value))}` : "";
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const response = await fetch("/api/admin/markups", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      if (!response.ok) throw new Error(await readApiError(response, "Mesob's percents could not be saved."));
      const next = await response.json() as Markups;
      setSaved(next);
      setNotice("Saved. Customers see the new prices now; owners were told, and still get their own price.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Mesob's percents could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const field = (key: "shopPercent" | "servicePercent", label: string) => (
    <label className="field-label">{label}
      <span className="markup-input"><input type="number" inputMode="decimal" min={0} max={markupLimit} step="0.5" value={form[key]}
        onChange={(event) => setForm({ ...form, [key]: event.target.value })} disabled={!saved} /> %</span>
      <small>{example(form[key])}</small>
    </label>
  );

  return (
    <form className="service-fee-box shop-charge markups-admin" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">Mesob&apos;s percent on owners&apos; prices</p>
        <label>Added to every price customers see</label>
        <small>Shop owners and service owners set their own price; customers see it with this percent on top (sales and choices too). Owners always get their own price; the difference is Mesob&apos;s. Mesob&apos;s own products don&apos;t get it.</small>
      </div>
      <div className="markup-fields">
        {field("shopPercent", "On shop owners' products")}
        {field("servicePercent", "On service owners' services")}
      </div>
      <button type="submit" className="button button-dark" disabled={busy || same || !saved}>{busy ? "Saving…" : "Save"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
    </form>
  );
}
