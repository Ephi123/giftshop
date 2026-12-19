"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { chapaFeeLimit, checkChapaFee } from "../lib/paymentMethods";

// Admin → Charges & shipping: customers in Ethiopia pay with Payo (no fee) unless they choose
// Chapa, which adds this percent of the order to what they pay. Abroad Chapa is the only way
// and nothing is added.

type Answer = { percent: number; payo: boolean; chapa: boolean };

export default function PaymentFeeAdmin() {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [percent, setPercent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/payment-fee", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, "Chapa's fee could not be loaded."));
        return response.json() as Promise<Answer>;
      })
      .then((value) => { if (active) { setAnswer(value); setPercent(String(value.percent)); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chapa's fee could not be loaded."); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaved("");
    const checked = checkChapaFee({ percent: Number(percent.replace(",", ".")) });
    if ("error" in checked) return setError(checked.error);
    setBusy(true);
    try {
      const response = await fetch("/api/admin/payment-fee", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked) });
      if (!response.ok) throw new Error(await readApiError(response, "Chapa's fee could not be saved."));
      const value = await response.json() as Answer;
      setAnswer(value);
      setPercent(String(value.percent));
      setSaved("Saved. New orders paid by Chapa in Ethiopia add this fee.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chapa's fee could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const example = Number(percent.replace(",", ".")) > 0 ? Math.round(1000 * Number(percent.replace(",", "."))) / 100 : 0;
  return (
    <form className="service-fee-box payment-fee-box" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">How customers pay</p>
        <label htmlFor="chapa-fee">Chapa&apos;s fee in Ethiopia</label>
        <small>Customers in Ethiopia pay with Payo by default (telebirr or a bank transfer, no fee). If they choose Chapa instead, this percent of the order is added and shown to them before they pay. Customers abroad always pay with Chapa in US dollars, with nothing added. Orders already placed keep their fee.</small>
        {answer && (
          <small className="payment-connected">
            Payo: {answer.payo ? "connected" : "not connected (set PAYO_API_KEY)"} · Chapa: {answer.chapa ? "connected" : "not connected (set CHAPA_SECRET_KEY)"}
          </small>
        )}
      </div>
      <div>
        <input id="chapa-fee" inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value)} aria-describedby="chapa-fee-example" disabled={!answer} max={chapaFeeLimit} />
        <b>%</b>
        <button type="submit" className="button button-dark" disabled={busy || !answer || percent === String(answer.percent)}>{busy ? "Saving…" : "Save"}</button>
      </div>
      <small id="chapa-fee-example" className="shop-charge-examples">Example: on a 1,000 birr order the customer pays {example.toLocaleString("en-US", { minimumFractionDigits: 2 })} birr more with Chapa.</small>
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="admin-notice" role="status">{saved}</p>}
    </form>
  );
}
