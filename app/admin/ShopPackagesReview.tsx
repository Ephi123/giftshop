"use client";

import { useEffect, useState } from "react";
import ProductMedia from "../components/ProductMedia";
import { readApiError } from "../components/form";
import { describeGiftFit } from "../lib/giftFinder";
import { itemsTotal, type PackageForReview } from "../lib/packages";
import { formatPrice } from "../lib/shop";
import { formatQuantity } from "../lib/units";

// Admin → Shop owners: the packages shop owners made from their products. Customers see one only
// after the admin approves it; an approved one can be taken off again with a reason.

export default function ShopPackagesReview() {
  const [packages, setPackages] = useState<PackageForReview[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const response = await fetch("/api/admin/shop-packages", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The packages could not be loaded."));
    setPackages(await response.json() as PackageForReview[]);
  }
  const reload = () => load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The packages could not be loaded."));
  useEffect(() => { void reload(); }, []);

  if (!packages.length) return error ? <p className="form-error" role="alert">{error}</p> : null;
  const waiting = packages.filter((pkg) => pkg.review === "waiting");
  const decided = packages.filter((pkg) => pkg.review !== "waiting");
  const done = (message: string) => { setNotice(message); void reload(); };
  const card = (pkg: PackageForReview) => <PackageReviewCard key={`${pkg.id}-${pkg.updatedAt}-${pkg.review}`} pkg={pkg} onDone={done} />;
  return (
    <section className="service-reviews-waiting" aria-label="Shop owners' packages">
      <p className="eyebrow">Shop owners&apos; packages{waiting.length ? ` · ${waiting.length} waiting for your approval` : ""}</p>
      <h2>{waiting.length ? "Check and publish the packages" : "Packages"}</h2>
      <p className="service-hint">A package holds only the owner&apos;s own approved products. They earn the package&apos;s price.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {waiting.map(card)}
      {decided.length > 0 && <details className="shop-owner-papers"><summary>Already checked ({decided.length})</summary>{decided.map(card)}</details>}
    </section>
  );
}

function PackageReviewCard({ pkg, onDone }: { pkg: PackageForReview; onDone: (message: string) => void }) {
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const approved = pkg.review === "approved";

  async function answer(body: Record<string, unknown>, message: string) {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/shop-packages/${pkg.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, version: pkg.updatedAt }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The package could not be saved."));
      onDone(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The package could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="service-review-card">
      <div className="service-review-photos">{pkg.image && <ProductMedia src={pkg.image} alt={pkg.name} />}</div>
      <div className="service-review-body">
        <p className="eyebrow">{approved ? (pkg.ownerActive ? "Approved" : "Approved · hidden by the owner") : pkg.review === "waiting" ? "Waiting" : "Sent back"} · {pkg.seller}</p>
        <h3>{pkg.name}</h3>
        {pkg.description && <p className="service-review-text">{pkg.description}</p>}
        {pkg.reviewNote && <p>You wrote: {pkg.reviewNote}</p>}
        <dl>
          <div><dt>Owner</dt><dd>{pkg.ownerName} · {pkg.ownerPhone}</dd></div>
          <div><dt>Holds</dt><dd>{pkg.items.map((item) => `${formatQuantity(item.quantity, item.unit)} ${item.name}`).join(", ")}</dd></div>
          {pkg.tag && <div><dt>Label</dt><dd>{pkg.tag}</dd></div>}
          {pkg.fit && <div><dt>Good for</dt><dd>{describeGiftFit(pkg.fit)}</dd></div>}
        </dl>
        <div className="service-review-price">
          <span>Package price<b>{formatPrice(pkg.price)}</b></span>
          <span>Bought separately<b>{formatPrice(itemsTotal(pkg.items))}</b></span>
        </div>
        {refusing ? (
          <form className="service-review-refuse" onSubmit={(event) => { event.preventDefault(); void answer({ notApproved: reason }, `${pkg.name} was sent back to ${pkg.seller}.`); }}>
            <label className="field-label">What should the owner change?
              <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={2} placeholder="e.g. Say how much coffee is in the package." />
            </label>
            <div><button type="submit" className="button button-dark" disabled={busy || !reason.trim()}>Send back</button><button type="button" className="text-button" onClick={() => setRefusing(false)}>Cancel</button></div>
          </form>
        ) : (
          <div className="service-review-actions">
            {!approved && <button type="button" className="button button-dark" disabled={busy} onClick={() => void answer({ approve: true }, `${pkg.name} is approved: customers can buy it for ${formatPrice(pkg.price)}.`)}>Approve and publish ✓</button>}
            {pkg.review !== "not-approved" && <button type="button" className="button button-outline" disabled={busy} onClick={() => setRefusing(true)}>{approved ? "Take off the shop…" : "Don't approve…"}</button>}
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}
