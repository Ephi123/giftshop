"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { checkShopFees, shopServiceCharge, type ShopFees } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";
import PaymentFeeAdmin from "./PaymentFeeAdmin";
import ShippingAdmin from "./ShippingAdmin";

// Admin → Charges & shipping: everything Mesob adds to what customers see, in one place.
// Products and services show their own price; at checkout the bag gets Mesob's charge on the
// products' total and on the booked service's price, then shipping by distance.

type Bands = {
  /** Where the bands are read and saved. */
  address: string;
  title: string;
  heading: string;
  text: string;
  /** What the amount is, in the band rows and examples: "Products total", "Service price". */
  amountLabel: string;
  example: string;
};

const bands: Bands[] = [
  {
    address: "/api/admin/shop-fees",
    title: "On the products' total",
    heading: "Mesob's charge on products",
    text: "At checkout, every product and package in the bag is added up, and this charge is worked out once from that total. Shop owners always get their own price.",
    amountLabel: "Products total",
    example: "products",
  },
  {
    address: "/api/admin/service-fee",
    title: "On the service's price",
    heading: "Mesob's charge on services",
    text: "When a bag has a booked service, this charge is worked out from the service's price (after the owner's sale) and added at checkout. Service owners always get their own price.",
    amountLabel: "Service price",
    example: "service",
  },
];

/** One set of bands: below a limit a fixed amount, up to a second limit a percent, above it a fixed amount. */
function ChargeBands({ setting }: { setting: Bands }) {
  const [fees, setFees] = useState<ShopFees | null>(null);
  const [form, setForm] = useState<Record<keyof ShopFees, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch(setting.address, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "Mesob's charge could not be loaded."));
      const loaded = await response.json() as ShopFees;
      if (!active) return;
      setFees(loaded);
      setForm(Object.fromEntries(Object.entries(loaded).map(([key, value]) => [key, String(value)])) as Record<keyof ShopFees, string>);
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Mesob's charge could not be loaded."); });
    return () => { active = false; };
  }, [setting.address]);

  if (!fees || !form) {
    return <section className="service-fee-box shop-charge">{error ? <p className="form-error" role="alert">{error}</p> : <small>Loading…</small>}</section>;
  }

  const asNumber = (text: string) => (text.trim() === "" ? NaN : Number(text));
  const checked = checkShopFees(Object.fromEntries(Object.entries(form).map(([key, text]) => [key, asNumber(text)])));
  const valid = !("error" in checked);
  const shown = valid ? checked : fees;
  const same = valid && (Object.keys(fees) as (keyof ShopFees)[]).every((key) => checked[key] === fees[key]);
  const field = (key: keyof ShopFees, label: string, unit: string) => (
    <label className="shop-percent">{label}
      <span className="shop-charge-input"><input type="number" inputMode="decimal" min="0" step="any" value={form[key]}
        onChange={(event) => { setForm({ ...form, [key]: event.target.value }); setSaved(""); }} /><i>{unit}</i></span>
    </label>
  );
  const example = (amount: number) => `${formatPrice(amount)} ${setting.example} → + ${formatPrice(shopServiceCharge(amount, shown))}`;

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaved("");
    if ("error" in checked) return setError(checked.error);
    if (!window.confirm("New orders are charged by these bands from now on. Orders already placed keep their charge.")) return;
    setBusy(true);
    try {
      const response = await fetch(setting.address, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked) });
      if (!response.ok) throw new Error(await readApiError(response, "Mesob's charge could not be saved."));
      setFees(await response.json() as ShopFees);
      setSaved("Saved. New orders are charged by these bands.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Mesob's charge could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="service-fee-box shop-percents shop-charge" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">{setting.heading}</p>
        <label>{setting.title}</label>
        <small>{setting.text}</small>
      </div>
      <div className="shop-charge-bands">
        <p><b>{setting.amountLabel} below</b>{field("lowLimit", "Amount", "birr")}<b>add</b>{field("lowFee", "Charge", "birr")}</p>
        <p><b>From there up to</b>{field("highLimit", "Amount", "birr")}<b>add</b>{field("servicePercent", "Charge", "%")}</p>
        <p><b>Above that, add</b>{field("highFee", "Charge", "birr")}</p>
      </div>
      <small className="shop-charge-examples">Examples: {example(Math.max(1, Math.round(shown.lowLimit * 0.6)))} · {example(Math.round((shown.lowLimit + shown.highLimit) / 2))} · {example(Math.round(shown.highLimit * 1.3))}</small>
      <button type="submit" className="button button-dark" disabled={busy || same}>{busy ? "Saving…" : "Save"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="admin-notice" role="status">{saved}</p>}
    </form>
  );
}

export default function ChargesAdmin() {
  return (
    <div className="charges-admin">
      <section className="admin-users-heading">
        <div>
          <p className="eyebrow">What customers pay on top</p>
          <h2>Charges &amp; shipping</h2>
          <p>Products and services show their own price. At checkout Mesob adds its charge on the products&apos; total and on the booked service, then shipping by distance.</p>
        </div>
      </section>
      {bands.map((setting) => <ChargeBands key={setting.address} setting={setting} />)}
      <ShippingAdmin />
      <PaymentFeeAdmin />
    </div>
  );
}
