"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { formatPrice } from "../lib/shop";
import { checkSpendDiscount, spendDiscountFor, spendStepLimit, type SpendDiscount } from "../lib/spendDiscount";

// Admin → Charges & shipping: the spend discount. Spend at least an amount in one order and
// Mesob takes a percent off, in up to 4 steps.

type Row = { from: string; percent: string };
const toRows = (settings: SpendDiscount): Row[] => settings.steps.map((step) => ({ from: String(step.from), percent: String(step.percent) }));

export default function SpendDiscountAdmin() {
  const [saved, setSaved] = useState<SpendDiscount | null>(null);
  const [active, setActive] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function show(settings: SpendDiscount) {
    setSaved(settings);
    setActive(settings.active);
    setRows(toRows(settings));
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch("/api/admin/spend-discount", { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The spend discount could not be loaded."));
      const settings = await response.json() as SpendDiscount;
      if (active) show(settings);
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "The spend discount could not be loaded."); });
    return () => { active = false; };
  }, []);

  if (!saved) {
    return <section className="service-fee-box shop-charge">{error ? <p className="form-error" role="alert">{error}</p> : <small>Loading…</small>}</section>;
  }

  const checked = checkSpendDiscount({ active, steps: rows });
  const valid = !("error" in checked);
  const shown = valid ? checked : saved;
  const same = valid && JSON.stringify(checked) === JSON.stringify(saved);
  const change = (index: number, key: keyof Row, value: string) => {
    setRows(rows.map((row, at) => (at === index ? { ...row, [key]: value } : row)));
    setNotice("");
  };
  const examples = shown.steps.map((step) => {
    const amount = Math.round(step.from * 1.2);
    return `${formatPrice(amount)} → −${formatPrice(spendDiscountFor(amount, { active: true, steps: shown.steps }))}`;
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if ("error" in checked) return setError(checked.error);
    const question = checked.active
      ? "New orders get this discount from now on, paid by Mesob. Orders already placed keep theirs."
      : "Turn the spend discount off? New orders won't get it. Orders already placed keep theirs.";
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/spend-discount", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked) });
      if (!response.ok) throw new Error(await readApiError(response, "The spend discount could not be saved."));
      show(await response.json() as SpendDiscount);
      setNotice(checked.active ? "Saved. Customers see the discount in the bag and at checkout." : "Saved. The spend discount is off.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The spend discount could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="service-fee-box shop-percents shop-charge" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">Spend discount</p>
        <label>Spend more, pay less</label>
        <small>When one order&apos;s products, packages and service add up to an amount, Mesob takes a percent off (after any promo code; shipping, the QR keepsake, rides and fees don&apos;t count). The highest step reached counts. Mesob gives it: shop and service owners still get their full price. Customers see how much more to spend for the next step.</small>
      </div>
      <label className="word-card-active">
        <input type="checkbox" checked={active} onChange={(event) => { setActive(event.target.checked); setNotice(""); }} />
        <span>On: give this discount on new orders</span>
      </label>
      <div className="shop-charge-bands keepsake-steps">
        {rows.map((row, index) => (
          <p key={index}>
            <b>Spend from</b>
            <label className="shop-percent">Amount
              <span className="shop-charge-input"><input type="number" inputMode="decimal" min="1" step="any" value={row.from} onChange={(event) => change(index, "from", event.target.value)} /><i>birr</i></span>
            </label>
            <b>get</b>
            <label className="shop-percent">Off
              <span className="shop-charge-input"><input type="number" inputMode="decimal" min="1" max="90" step="any" value={row.percent} onChange={(event) => change(index, "percent", event.target.value)} /><i>%</i></span>
            </label>
            {rows.length > 1 && (
              <button type="button" className="text-button" onClick={() => { setRows(rows.filter((_, at) => at !== index)); setNotice(""); }}>Remove</button>
            )}
          </p>
        ))}
      </div>
      {rows.length < spendStepLimit && (
        <button type="button" className="button button-outline keepsake-add" onClick={() => {
          const last = rows[rows.length - 1];
          const from = Number(last?.from) || 1000;
          const percent = Number(last?.percent) || 0;
          setRows([...rows, { from: String(from * 2), percent: String(Math.min(90, percent + 5)) }]);
          setNotice("");
        }}>+ Add a step</button>
      )}
      <small className="shop-charge-examples">Examples: {examples.join(" · ")}</small>
      <button type="submit" className="button button-dark" disabled={busy || same}>{busy ? "Saving…" : "Save"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && !valid && <p className="form-error" role="alert">{checked.error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
    </form>
  );
}
