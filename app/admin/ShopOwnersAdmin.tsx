"use client";

import { type FormEvent, useEffect, useState } from "react";
import { FieldError, PasswordInput, PasswordStrengthMeter, SubmitButton, readApiError, useFormValidation } from "../components/form";
import { checkShopFees, shopCustomerPrice, shopLimits, shopServiceCharge, type ShopFees, type ShopProductForReview } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";
import { limits, validateDeliveryAccount } from "../lib/validation";
import { OwnerPassword } from "./ServicesAdmin";
import { Stars } from "../components/ServiceRating";
import { type DocumentsStatus, type OwnerDocument } from "../lib/trust";
import { PapersCheck, paperState } from "./PapersCheck";
import { sellerPolicyVersion } from "../lib/sellerPolicy";

// Admin → Shop owners: Mesbo's service charge, products waiting for approval, money to send,
// new shop owner accounts, and each owner's products and money.

type Owner = {
  id: string; businessName: string; category: string; active: boolean; name: string; phone: string | null; email: string | null;
  earned: number; mesboEarned: number; available: number; withdrawn: number;
  offReason: string | null; documentsStatus: DocumentsStatus; documentsNote: string | null; policyVersion: string | null; policyAgreedAt: string | null; documents: OwnerDocument[];
  reports: number; openReports: number; rating: { average: number; count: number } | null;
  ratings: { id: string; stars: number; name: string; text: string; ratedAt: string; product: string; hidden: boolean }[];
  products: {
    id: string; name: string; price: number; customerPrice: number; stock: number; image: string | null; isActive: boolean; hidden: boolean;
    review: "waiting" | "approved" | "not-approved"; reviewNote: string | null;
  }[];
};

const emptyAccount = { name: "", email: "", phone: "", password: "" };
const other = "other";

/** Mesbo's service charge by price band: one setting for all shop owners' products. */
function MesboCharge({ fees, count, onSaved }: { fees: ShopFees; count: number; onSaved: () => void }) {
  const [form, setForm] = useState<Record<keyof ShopFees, string>>({
    lowLimit: String(fees.lowLimit), lowFee: String(fees.lowFee), servicePercent: String(fees.servicePercent),
    highLimit: String(fees.highLimit), highFee: String(fees.highFee),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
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
  const example = (price: number) => `${formatPrice(price)} + ${formatPrice(shopServiceCharge(price, shown))} = ${formatPrice(shopCustomerPrice(price, shown))}`;

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaved("");
    if ("error" in checked) return setError(checked.error);
    if (count > 0 && !window.confirm(`The price of all ${count} shop owners' products changes now. Orders already placed keep their price.`)) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/shop-fees", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked) });
      if (!response.ok) throw new Error(await readApiError(response, "Mesbo's service charge could not be saved."));
      setSaved("Saved. Every shop owner's price for customers follows the new charge.");
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Mesbo's service charge could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="service-fee-box shop-percents shop-charge" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">Mesbo&apos;s service charge</p>
        <label>Added to every shop owner&apos;s price, by price</label>
        <small>Customers pay the owner&apos;s price plus this charge, and shipping by distance at checkout like any order. Change it any time: every shop owner&apos;s price changes at once, and the owner always gets their own price.</small>
      </div>
      <div className="shop-charge-bands">
        <p><b>Below</b>{field("lowLimit", "Price", "birr")}<b>add</b>{field("lowFee", "Charge", "birr")}</p>
        <p><b>From there up to</b>{field("highLimit", "Price", "birr")}<b>add</b>{field("servicePercent", "Charge", "%")}</p>
        <p><b>Above that, add</b>{field("highFee", "Charge", "birr")}</p>
      </div>
      <small className="shop-charge-examples">Examples: {example(Math.max(1, Math.round(shown.lowLimit * 0.6)))} · {example(Math.round((shown.lowLimit + shown.highLimit) / 2))} · {example(Math.round(shown.highLimit * 1.3))}</small>
      <button type="submit" className="button button-dark" disabled={busy || same}>{busy ? "Saving…" : "Save"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="admin-notice" role="status">{saved}</p>}
    </form>
  );
}

/** A product waiting for approval: everything the owner entered, the price, and the answer. */
function ReviewCard({ product, onDone }: { product: ShopProductForReview; onDone: (message: string) => void }) {
  const [photo, setPhoto] = useState(0);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function answer(body: Record<string, unknown>, done: string) {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/shop-products/${product.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, version: product.updatedAt }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The product could not be saved."));
      onDone(done);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The product could not be saved.");
      setBusy(false);
    }
  }

  return (
    <article className="service-review-card">
      <div className="service-review-photos">
        <img src={product.images[photo] || product.images[0]} alt={product.name} />
        {product.images.length > 1 && <div>{product.images.map((image, index) => (
          <button type="button" key={index} className={photo === index ? "selected" : ""} onClick={() => setPhoto(index)} aria-label={`Photo ${index + 1}`}><img src={image} alt="" /></button>
        ))}</div>}
      </div>
      <div className="service-review-body">
        <p className="eyebrow">{product.changed ? "Changed" : "New"} · {product.category} · {product.businessName}</p>
        <h3>{product.name}</h3>
        <p className="service-review-text">{product.description}</p>
        <dl>
          <div><dt>Owner</dt><dd>{product.ownerName} · {product.ownerPhone}</dd></div>
          {!product.papersOk && <div><dt>Papers</dt><dd>Not accepted yet: it goes on sale once you accept the owner's papers.</dd></div>}
          <div><dt>In stock</dt><dd>{product.stock.toLocaleString()}</dd></div>
        </dl>
        <div className="service-review-price">
          <span>Owner&apos;s price<b>{formatPrice(product.price)}</b></span>
          <span aria-hidden="true">+</span>
          <span>Mesbo&apos;s service charge<b>{formatPrice(product.customerPrice - product.price)}</b></span>
          <span aria-hidden="true">=</span>
          <span>Customers pay<b>{formatPrice(product.customerPrice)}</b></span>
        </div>
        {refusing ? (
          <form className="service-review-refuse" onSubmit={(event) => { event.preventDefault(); void answer({ notApproved: reason }, `${product.name} was sent back to ${product.businessName}.`); }}>
            <label className="field-label">What should the owner change?
              <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={2} placeholder="e.g. Use a clear photo of the product itself." />
            </label>
            <div><button type="submit" className="button button-dark" disabled={busy || !reason.trim()}>Send back</button><button type="button" className="text-button" onClick={() => setRefusing(false)}>Cancel</button></div>
          </form>
        ) : (
          <div className="service-review-actions">
            <button type="button" className="button button-dark" disabled={busy} onClick={() => void answer({ approve: true }, `${product.name} is approved: customers pay ${formatPrice(product.customerPrice)}.`)}>Approve and publish ✓</button>
            <button type="button" className="button button-outline" disabled={busy} onClick={() => setRefusing(true)}>Don&apos;t approve…</button>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}

/** Approves every waiting product at once, each in the version shown. */
function ApproveAll({ products, onDone }: { products: ShopProductForReview[]; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function approveAll() {
    if (!window.confirm(`Publish all ${products.length} products? Look at the photos and text first.`)) return;
    setBusy(true);
    const left: string[] = [];
    for (const product of products) {
      const response = await fetch(`/api/admin/shop-products/${product.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve: true, version: product.updatedAt }),
      }).catch(() => null);
      if (!response?.ok) left.push(product.name);
    }
    setBusy(false);
    const approved = products.length - left.length;
    onDone(left.length ? `${approved} approved. Still waiting (changed by the owner just now, or not saved): ${left.join(", ")}.` : `All ${approved} products are approved and published.`);
  }
  return (
    <div className="service-approve-all">
      <span>All {products.length} look right?</span>
      <button type="button" className="button button-dark" disabled={busy} onClick={() => void approveAll()}>{busy ? "Approving…" : `Approve all ${products.length} ✓`}</button>
    </div>
  );
}


/** The shop categories, or one typed by the admin. */
type Kind = { id: string; name: string; owners: number; ownerProducts: number; shopProducts: number; unused: boolean };

const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

/** The kinds of product (shop categories) shop owners are made for: add, rename, or delete an unused one. */
function ShopKinds({ onChanged }: { onChanged: () => void }) {
  const [kinds, setKinds] = useState<Kind[] | null>(null);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const response = await fetch("/api/admin/shop-categories", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The kinds of product could not be loaded."));
    setKinds(await response.json() as Kind[]);
  }
  useEffect(() => { void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The kinds of product could not be loaded.")); }, []);

  async function send(method: string, body: unknown, done: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/shop-categories", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readApiError(response, "The change could not be saved."));
      setNotice(done);
      await load();
      onChanged();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (clean.length < 2) return setError("Enter the kind of product (2–40 characters).");
    if (await send("POST", { name: clean }, `"${clean}" added. Choose it when you create a shop owner.`)) setName("");
  }

  return (
    <section className="service-fee-box shop-kinds" aria-label="Kinds of product">
      <div>
        <p className="eyebrow">Kinds of product{kinds ? ` · ${kinds.length}` : ""}</p>
        <h2>What shop owners can sell</h2>
        <small>Each shop owner sells one kind. Add a new kind here, then choose it when you create their account. Customers see it as a category in the shop.</small>
      </div>
      <form className="shop-kind-add" onSubmit={(event) => void add(event)} noValidate>
        <label className="field-label">New kind of product
          <input value={name} onChange={(event) => { setName(event.target.value); setError(""); setNotice(""); }} maxLength={40} placeholder="e.g. Handmade baskets" />
        </label>
        <button type="submit" className="button button-dark" disabled={busy || name.trim().length < 2}>Add kind</button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {kinds === null ? !error && <p>Loading…</p> : kinds.length === 0 ? <p className="service-hint">No kinds yet.</p> : (
        <ul className="shop-kinds-list">
          {kinds.map((kind) => (
            <li key={kind.id}>
              {renaming?.id === kind.id ? (
                <form className="shop-kind-rename" onSubmit={(event) => {
                  event.preventDefault();
                  void send("PATCH", renaming, "Renamed.").then((saved) => { if (saved) setRenaming(null); });
                }}>
                  <input value={renaming.name} onChange={(event) => setRenaming({ ...renaming, name: event.target.value })} maxLength={40} aria-label={`New name for ${kind.name}`} autoFocus />
                  <button type="submit" className="button button-dark" disabled={busy}>Save</button>
                  <button type="button" className="text-button" onClick={() => setRenaming(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <span>
                    <b>{kind.name}</b>
                    <small>{kind.unused ? "Not used yet" : [
                      kind.owners ? plural(kind.owners, "shop owner", "shop owners") : "",
                      kind.ownerProducts ? plural(kind.ownerProducts, "owner product", "owner products") : "",
                      kind.shopProducts ? plural(kind.shopProducts, "Mesbo product", "Mesbo products") : "",
                    ].filter(Boolean).join(" · ") || "Used by past products"}</small>
                  </span>
                  <span className="shop-kind-actions">
                    <button type="button" className="text-button" onClick={() => { setRenaming({ id: kind.id, name: kind.name }); setError(""); setNotice(""); }}>Rename</button>
                    {kind.unused && (
                      <button type="button" className="text-button" disabled={busy} onClick={() => {
                        if (window.confirm(`Delete "${kind.name}"?`)) void send("DELETE", { id: kind.id }, `"${kind.name}" deleted.`);
                      }}>Delete</button>
                    )}
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What buyers gave an owner's products; a rude or off-topic one can be hidden. */
function OwnerRatings({ owner, onDone }: { owner: Owner; onDone: (message: string) => void }) {
  async function toggle(id: string, hidden: boolean) {
    const response = await fetch(`/api/admin/shop-ratings/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hidden }) });
    onDone(response.ok ? (hidden ? "The rating is hidden from customers." : "The rating is shown again.") : await readApiError(response, "The rating could not be changed."));
  }
  return (
    <details className="shop-owner-ratings">
      <summary>Ratings ({owner.ratings.length})</summary>
      <ul className="service-reviews">
        {owner.ratings.map((rating) => (
          <li key={rating.id} className={rating.hidden ? "hidden-review" : ""}>
            <div><Stars count={rating.stars} /><b>{rating.name}</b><small>{rating.product} · {new Date(rating.ratedAt).toLocaleDateString([], { dateStyle: "medium" })}{rating.hidden ? " · hidden" : ""}</small>
              <button type="button" className="text-button" onClick={() => void toggle(rating.id, !rating.hidden)}>{rating.hidden ? "Show" : "Hide"}</button></div>
            {rating.text && <p>{rating.text}</p>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function CategoryField({ value, categories, onChange }: { value: string; categories: string[]; onChange: (value: string) => void }) {
  const [typing, setTyping] = useState(value !== "" && !categories.includes(value));
  return (
    <label className="field-label">Kind of product (shop category)
      <select value={typing ? other : value} onChange={(event) => { setTyping(event.target.value === other); onChange(event.target.value === other ? "" : event.target.value); }}>
        <option value="">Choose one</option>
        {categories.map((name) => <option value={name} key={name}>{name}</option>)}
        <option value={other}>A new kind…</option>
      </select>
      {typing && <input value={value} onChange={(event) => onChange(event.target.value)} maxLength={40} placeholder="e.g. Handmade baskets" aria-label="New kind of product" />}
    </label>
  );
}

export default function ShopOwnersAdmin({ onChange }: { onChange?: () => void } = {}) {
  const [owners, setOwners] = useState<Owner[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [waiting, setWaiting] = useState<ShopProductForReview[]>([]);
  const [fees, setFees] = useState<ShopFees | null>(null);
  const [account, setAccount] = useState(emptyAccount);
  const [businessName, setBusinessName] = useState("");
  const [category, setCategory] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ id: string; businessName: string; category: string } | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const accountForm = useFormValidation(account, validateDeliveryAccount);

  async function refresh() {
    const response = await fetch("/api/admin/shop-owners", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "Shop owners could not be loaded."));
    const data = await response.json() as { owners: Owner[]; categories: string[] };
    setOwners(data.owners);
    setCategories(data.categories);
    const [reviews, percents] = await Promise.all(["/api/admin/shop-products", "/api/admin/shop-fees"].map((address) => fetch(address, { cache: "no-store" })));
    if (reviews.ok) setWaiting(await reviews.json() as ShopProductForReview[]);
    if (percents.ok) setFees(await percents.json() as ShopFees);
  }
  useEffect(() => {
    refresh().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Shop owners could not be loaded."));
  }, []);

  async function send(address: string, method: string, body: unknown, done: string) {
    setError("");
    setNotice("");
    try {
      const response = await fetch(address, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readApiError(response, "The change could not be saved."));
      setNotice(done);
      await refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      return false;
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!accountForm.check(event)) return;
    if (businessName.trim().length < shopLimits.businessName.min) return setError("Enter the business name (2–80 characters).");
    if (category.trim().length < 2) return setError("Choose or type the kind of product (2–40 characters).");
    setCreating(true);
    const created = await send("/api/admin/shop-owners", "POST", { ...account, businessName, category },
      `Account for ${businessName.trim()} created. Give them the email and temporary password privately: they sign in, choose their own password, and add their products.`);
    setCreating(false);
    if (!created) return;
    setAccount(emptyAccount);
    setBusinessName("");
    setCategory("");
    setFormKey((current) => current + 1);
    accountForm.reset();
  }

  const refreshWith = (message: string) => { setNotice(message); onChange?.(); void refresh().catch(() => undefined); };
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (owners || []).filter((owner) => {
    const text = [owner.businessName, owner.category, owner.name, owner.phone, owner.email, ...owner.products.map((product) => product.name)].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const papersWaiting = (owners || []).filter((owner) => owner.documentsStatus === "waiting");
  const field = (name: keyof typeof emptyAccount) => ({
    value: account[name],
    onChange: (event: { target: { value: string } }) => setAccount({ ...account, [name]: event.target.value }),
    ...accountForm.field(name, "shop-owner"),
  });

  return (
    <div className="admin-delivery-people services-admin">
      {fees && <MesboCharge fees={fees}
        count={(owners || []).reduce((sum, owner) => sum + owner.products.filter((product) => product.review === "approved").length, 0)}
        onSaved={() => void refresh().catch(() => undefined)} />}

      {papersWaiting.length > 0 && (
        <section className="service-reviews-waiting" aria-label="Papers to check">
          <p className="eyebrow">Papers to check · {papersWaiting.length}</p>
          <h2>Business licences and national IDs</h2>
          <p className="service-hint">A shop owner's products are for sale only after you accept their papers. Check the names match, and that the licence is for what they sell.</p>
          {papersWaiting.map((owner) => (
            <article className="service-review-card shop-papers-card" key={owner.id}>
              <p className="eyebrow">{owner.category} · {owner.name} · {owner.phone}</p>
              <h3>{owner.businessName}</h3>
              <PapersCheck owner={owner} base="/api/admin/shop-owners" sells="products" onDone={refreshWith} />
            </article>
          ))}
        </section>
      )}

      {waiting.length > 0 && (
        <section className="service-reviews-waiting" aria-label="Products waiting for approval">
          <p className="eyebrow">Waiting for your approval · {waiting.length}</p>
          <h2>Check and publish</h2>
          <p className="service-hint">Customers see a shop owner&apos;s product only after you approve it, and again after they change its name, price, text or photos. Stock changes need no approval.</p>
          {notice && <p className="admin-notice" role="status">{notice}</p>}
          {waiting.length > 1 && <ApproveAll key={waiting.map((product) => product.updatedAt).join()} products={waiting} onDone={refreshWith} />}
          {waiting.map((product) => <ReviewCard key={`${product.id}-${product.updatedAt}`} product={product} onDone={refreshWith} />)}
        </section>
      )}

      <ShopKinds onChanged={() => void refresh().catch(() => undefined)} />

      <form className="delivery-account-form" onSubmit={(event) => void create(event)} noValidate>
        <p className="eyebrow">Shop owners</p>
        <h2>Create a shop owner account</h2>
        <p className="service-hint">They sell their own products of one kind. They add products and stock; you approve each product; they see their sales and withdraw their money.</p>
        <div className="form-pair">
          <label className="field-label">Business name
            <input value={businessName} onChange={(event) => setBusinessName(event.target.value)} maxLength={shopLimits.businessName.max} placeholder="e.g. Tigist Crafts" />
          </label>
          <CategoryField key={formKey} value={category} categories={categories} onChange={setCategory} />
        </div>
        <div className="form-pair">
          <label className="field-label">Owner&apos;s full name
            <input {...field("name")} maxLength={limits.personName.max} autoComplete="off" />
            <FieldError idPrefix="shop-owner" name="name" message={accountForm.errors.name} />
          </label>
          <label className="field-label">Email
            <input type="email" {...field("email")} autoComplete="off" />
            <FieldError idPrefix="shop-owner" name="email" message={accountForm.errors.email} />
          </label>
        </div>
        <div className="form-pair">
          <label className="field-label">Phone number
            <input type="tel" inputMode="tel" {...field("phone")} placeholder="0912 345 678" autoComplete="off" />
            <FieldError idPrefix="shop-owner" name="phone" message={accountForm.errors.phone} />
          </label>
          <label className="field-label">Temporary password
            <PasswordInput {...field("password")} autoComplete="new-password" />
            <PasswordStrengthMeter value={account.password} />
            <FieldError idPrefix="shop-owner" name="password" message={accountForm.errors.password} />
          </label>
        </div>
        {error && <p className="form-error form-error-banner" role="alert">{error}</p>}
        {notice && <p className="admin-notice" role="status">{notice}</p>}
        <SubmitButton busy={creating} busyLabel="Creating…">Create shop owner</SubmitButton>
      </form>

      {owners === null ? !error && <p>Loading…</p> : owners.length === 0 ? (
        <div className="orders-empty"><h3>No shop owners yet.</h3><p>Create the first account above. Their products show on the shop once you approve them.</p></div>
      ) : (
        <>
          <div className="admin-search" role="search">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by business, kind, person, phone or product" aria-label="Search shop owners" />
            {search && <button type="button" className="text-button" onClick={() => setSearch("")}>Clear</button>}
          </div>
          {shown.length === 0 && <p className="word-card-empty">No shop owners match.</p>}
          {shown.map((owner) => (
            <article className="service-owner-card" key={owner.id}>
              {editing?.id === owner.id ? (
                <form className="service-owner-edit" onSubmit={(event) => {
                  event.preventDefault();
                  void send("/api/admin/shop-owners", "PATCH", editing, "Saved.").then((saved) => { if (saved) setEditing(null); });
                }}>
                  <label className="field-label">Business name
                    <input value={editing.businessName} onChange={(event) => setEditing({ ...editing, businessName: event.target.value })} maxLength={shopLimits.businessName.max} />
                  </label>
                  <CategoryField value={editing.category} categories={categories} onChange={(value) => setEditing({ ...editing, category: value })} />
                  <button type="submit" className="button button-dark">Save</button>
                  <button type="button" className="button button-outline" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <div className="service-owner-top">
                  <div>
                    <p>{owner.active ? "ACTIVE" : "TURNED OFF · PRODUCTS HIDDEN"} · {owner.category.toUpperCase()}</p>
                    {!owner.active && owner.offReason && <span className="shop-owner-off">Why: {owner.offReason}</span>}
                    <h3>{owner.businessName}</h3>
                    <span>{owner.name} · {owner.phone}{owner.email ? ` · ${owner.email}` : ""}</span>
                    <span className="shop-owner-trust">
                      <b className={`paper-${owner.documentsStatus}`}>{paperState[owner.documentsStatus]}</b> · {owner.policyVersion === sellerPolicyVersion && owner.policyAgreedAt ? `agreed to the seller policy on ${new Date(owner.policyAgreedAt).toLocaleDateString([], { dateStyle: "medium" })}` : owner.policyVersion ? "agreed to an older seller policy" : "hasn't agreed to the seller policy yet"}
                      {owner.rating ? <> · ★ {owner.rating.average.toFixed(1)} ({owner.rating.count})</> : " · no ratings yet"}
                      {owner.reports > 0 && <> · ⚑ {owner.reports} report{owner.reports === 1 ? "" : "s"}{owner.openReports ? ` (${owner.openReports} open)` : ""}</>}
                    </span>
                    <span>Sold <b>{formatPrice(owner.earned)}</b> for them and <b>{formatPrice(owner.mesboEarned)}</b> for Mesbo · they can withdraw <b>{formatPrice(owner.available)}</b> · sent so far <b>{formatPrice(owner.withdrawn)}</b></span>
                  </div>
                  <div className="service-owner-actions">
                    <button type="button" className="text-button" onClick={() => setEditing({ id: owner.id, businessName: owner.businessName, category: owner.category })}>Edit</button>
                    <button type="button" className={`button ${owner.active ? "button-outline" : "button-dark"}`} onClick={() => void send("/api/admin/shop-owners", "PATCH", { id: owner.id, active: !owner.active }, `${owner.businessName} is ${owner.active ? "turned off: customers no longer see their products" : "active again"}.`)}>
                      {owner.active ? "Turn off" : "Turn on"}
                    </button>
                  </div>
                </div>
              )}
              <div className="service-owner-account"><OwnerPassword owner={owner} base="/api/admin/shop-owners" /></div>
              {owner.documentsStatus !== "waiting" && owner.documents.length > 0 && (
                <details className="shop-owner-papers">
                  <summary>Papers{owner.documentsStatus === "not-approved" && owner.documentsNote ? ` · sent back: ${owner.documentsNote}` : ""}</summary>
                  <PapersCheck owner={owner} base="/api/admin/shop-owners" sells="products" onDone={refreshWith} />
                </details>
              )}
              {owner.ratings.length > 0 && <OwnerRatings owner={owner} onDone={refreshWith} />}
              {owner.products.length === 0 ? <small>No products added yet.</small> : (
                <ul>
                  {owner.products.map((product) => (
                    <li key={product.id}>
                      {product.image ? <img src={product.image} alt="" loading="lazy" /> : <span />}
                      <span>
                        <b>{product.name}</b>
                        <small>Owner {formatPrice(product.price)} → customers {formatPrice(product.customerPrice)} · {product.stock.toLocaleString()} in stock
                          {product.review === "waiting" ? " · waiting for your approval" : product.review === "not-approved" ? ` · sent back: ${product.reviewNote}` : product.hidden ? " · hidden by you" : product.isActive ? "" : " · not shown by the owner"}</small>
                      </span>
                      <button type="button" className="text-button" onClick={() => void send(`/api/admin/shop-products/${product.id}`, "PATCH", { hidden: !product.hidden }, `${product.name} is ${product.hidden ? "shown again" : "hidden from customers"}.`)}>
                        {product.hidden ? "Show" : "Hide"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </>
      )}

    </div>
  );
}
