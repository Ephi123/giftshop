"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { formatPrice } from "../lib/shop";
import { checkKeepsakeTiers, keepsakeFee, keepsakeTierLimit, type KeepsakeTier } from "../lib/keepsake";

// Admin → Charges & shipping: the epoxy QR keepsake. A gift with a message gets its QR code set in
// epoxy for the recipient; the charge goes by the order's price, in up to 4 steps.

type Row = { upTo: string; fee: string };
const toRows = (tiers: KeepsakeTier[]): Row[] => tiers.map((tier) => ({ upTo: tier.upTo === null ? "" : String(tier.upTo), fee: String(tier.fee) }));
const fromRows = (rows: Row[]) => rows.map((row, index) => ({ upTo: index === rows.length - 1 ? null : row.upTo, fee: row.fee }));

export default function KeepsakeAdmin() {
  const [saved, setSaved] = useState<KeepsakeTier[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch("/api/admin/keepsake", { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The QR keepsake charge could not be loaded."));
      const tiers = await response.json() as KeepsakeTier[];
      if (!active) return;
      setSaved(tiers);
      setRows(toRows(tiers));
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "The QR keepsake charge could not be loaded."); });
    return () => { active = false; };
  }, []);

  if (!saved) {
    return <section className="service-fee-box shop-charge">{error ? <p className="form-error" role="alert">{error}</p> : <small>Loading…</small>}</section>;
  }

  const checked = checkKeepsakeTiers(fromRows(rows));
  const valid = !("error" in checked);
  const shown = valid ? checked : saved;
  const same = valid && JSON.stringify(checked) === JSON.stringify(saved);
  const change = (index: number, key: keyof Row, value: string) => {
    setRows(rows.map((row, at) => (at === index ? { ...row, [key]: value } : row)));
    setNotice("");
  };
  const lastLimit = (index: number) => (index > 0 ? Number(rows[index - 1].upTo) || 0 : 0);
  const examples = shown.map((tier, index) => {
    const before = index > 0 ? shown[index - 1].upTo ?? 0 : 0;
    const amount = tier.upTo === null ? Math.round(before * 1.5) || 1000 : Math.max(1, Math.round((before + tier.upTo) / 2));
    return `${formatPrice(amount)} → + ${formatPrice(keepsakeFee(amount, shown))}`;
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if ("error" in checked) return setError(checked.error);
    if (!window.confirm("New orders with a gift message are charged by these steps from now on. Orders already placed keep their charge.")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/keepsake", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked) });
      if (!response.ok) throw new Error(await readApiError(response, "The QR keepsake charge could not be saved."));
      const tiers = await response.json() as KeepsakeTier[];
      setSaved(tiers);
      setRows(toRows(tiers));
      setNotice("Saved. New gifts with a message are charged by these steps.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The QR keepsake charge could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="service-fee-box shop-percents shop-charge" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">QR keepsake in epoxy</p>
        <label>On a gift with a message</label>
        <small>When a buyer adds a gift message (words, video, voice or a song), Mesob sets its QR code in epoxy and gives it to the recipient. This charge is added at checkout, by the order&apos;s price (products and service, before any promo code). It counts for Mesob&apos;s products and every shop&apos;s and service&apos;s.</small>
      </div>
      <div className="shop-charge-bands keepsake-steps">
        {rows.map((row, index) => {
          const last = index === rows.length - 1;
          return (
            <p key={index}>
              <b>{last ? (index === 0 ? "Any order" : `Above ${formatPrice(lastLimit(index))}`) : index === 0 ? "Order up to" : `From ${formatPrice(lastLimit(index))} up to`}</b>
              {!last && (
                <label className="shop-percent">Amount
                  <span className="shop-charge-input"><input type="number" inputMode="decimal" min="1" step="any" value={row.upTo} onChange={(event) => change(index, "upTo", event.target.value)} /><i>birr</i></span>
                </label>
              )}
              <b>add</b>
              <label className="shop-percent">Charge
                <span className="shop-charge-input"><input type="number" inputMode="decimal" min="0" step="any" value={row.fee} onChange={(event) => change(index, "fee", event.target.value)} /><i>birr</i></span>
              </label>
              {rows.length > 1 && (
                <button type="button" className="text-button" onClick={() => { setRows(rows.filter((_, at) => at !== index)); setNotice(""); }}>Remove</button>
              )}
            </p>
          );
        })}
      </div>
      {rows.length < keepsakeTierLimit && (
        <button type="button" className="button button-outline keepsake-add" onClick={() => {
          const top = Math.max(0, ...rows.slice(0, -1).map((row) => Number(row.upTo) || 0));
          const next = [...rows];
          next.splice(rows.length - 1, 0, { upTo: String(top ? top * 2 : 1000), fee: rows[rows.length - 1]?.fee ?? "0" });
          setRows(next);
          setNotice("");
        }}>+ Add a price step</button>
      )}
      <small className="shop-charge-examples">Examples: {examples.join(" · ")}</small>
      <button type="submit" className="button button-dark" disabled={busy || same}>{busy ? "Saving…" : "Save"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && !valid && <p className="form-error" role="alert">{checked.error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
    </form>
  );
}
