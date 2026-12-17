"use client";

import { type FormEvent, useEffect, useState } from "react";
import { FieldError, PasswordInput, PasswordStrengthMeter, SubmitButton, readApiError, useFormValidation } from "../components/form";
import { shopLimits, type ShopProductForReview } from "../lib/shopOwners";
import ProductMedia from "../components/ProductMedia";
import { describeGiftFit } from "../lib/giftFinder";
import { formatPrice } from "../lib/shop";
import { formatQuantity, quantityStep, soldByKg } from "../lib/units";
import { limits, validateDeliveryAccount } from "../lib/validation";
import { OwnerPassword } from "./ServicesAdmin";
import { Stars } from "../components/ServiceRating";
import { type DocumentsStatus, type OwnerDocument } from "../lib/trust";
import { PapersCheck, paperState } from "./PapersCheck";
import ShopPackagesReview from "./ShopPackagesReview";
import { sellerLink } from "../lib/sellers";
import { sellerPolicyVersion } from "../lib/sellerPolicy";

// Admin → Shop owners: Mesob's service charge, products waiting for approval, money to send,
// new shop owner accounts, and each owner's products and money.

type Owner = {
  id: string; businessName: string; pageId: string; pageFilled: boolean; category: string; active: boolean; name: string; phone: string | null; email: string | null;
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

/** A product waiting for approval: everything the owner entered, the price, and the answer. */
function ReviewCard({ product, onDone }: { product: ShopProductForReview; onDone: (message: string) => void }) {
  const [photo, setPhoto] = useState(0);
  const details = product.details;
  // Every picture customers can see, with the colour it belongs to.
  const pictures = [
    ...product.images.map((source) => ({ source, color: "" })),
    ...(details.colors || []).flatMap((color) => (color.images || []).map((source) => ({ source, color: color.name }))),
    ...(details.animation ? [{ source: details.animation, color: "" }] : []),
  ];
  const shown = pictures[photo] || pictures[0];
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
        {shown && <ProductMedia key={shown.source} src={shown.source} alt={product.name} video="controls" />}
        {shown?.color && <p>Colour: <b>{shown.color}</b></p>}
        {pictures.length > 1 && <div>{pictures.map((picture, index) => (
          <button type="button" key={index} className={photo === index ? "selected" : ""} onClick={() => setPhoto(index)} title={picture.color || undefined} aria-label={`Photo ${index + 1}${picture.color ? `, ${picture.color}` : ""}`}><ProductMedia src={picture.source} alt="" /></button>
        ))}</div>}
      </div>
      <div className="service-review-body">
        <p className="eyebrow">{product.changed ? "Changed" : "New"} · {product.category} · {product.businessName}</p>
        <h3>{product.name}</h3>
        <p className="service-review-text">{product.description}</p>
        <dl>
          <div><dt>Owner</dt><dd>{product.ownerName} · {product.ownerPhone}</dd></div>
          {!product.papersOk && <div><dt>Papers</dt><dd>Not accepted yet: it goes on sale once you accept the owner's papers.</dd></div>}
          <div><dt>In stock</dt><dd>{formatQuantity(product.stock, details.saleUnit)}{soldByKg(details) && `, sold in steps of ${formatQuantity(quantityStep(details), "kg")}`}</dd></div>
          {details.colors && <div><dt>Colours</dt><dd className="owner-product-colors">{details.colors.map((color) => <span key={color.name}><i style={{ backgroundColor: color.hex }} aria-hidden="true" />{color.name}</span>)}</dd></div>}
          {details.sizes && <div><dt>Sizes</dt><dd>{details.sizes.join(", ")}</dd></div>}
          {details.tag && <div><dt>Label</dt><dd>{details.tag}</dd></div>}
          {details.fit && <div><dt>Good for</dt><dd>{describeGiftFit(details.fit)}</dd></div>}
        </dl>
        <div className="service-review-price">
          <span>Owner&apos;s price, as customers see it<b>{formatPrice(product.price)}{soldByKg(details) && " per kg"}</b></span>
          <span>Mesob&apos;s charge<b>added on the bag at checkout</b></span>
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
            <button type="button" className="button button-dark" disabled={busy} onClick={() => void answer({ approve: true }, `${product.name} is approved: customers see ${formatPrice(product.price)}.`)}>Approve and publish ✓</button>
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
                      kind.shopProducts ? plural(kind.shopProducts, "Mesob product", "Mesob products") : "",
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
    const reviews = await fetch("/api/admin/shop-products", { cache: "no-store" });
    if (reviews.ok) setWaiting(await reviews.json() as ShopProductForReview[]);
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

      <ShopPackagesReview />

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
                    <span>Sold <b>{formatPrice(owner.earned)}</b> for them and <b>{formatPrice(owner.mesboEarned)}</b> for Mesob · they can withdraw <b>{formatPrice(owner.available)}</b> · sent so far <b>{formatPrice(owner.withdrawn)}</b></span>
                  </div>
                  <div className="service-owner-actions">
                    {owner.active && owner.documentsStatus === "approved" && <a className="text-button" href={sellerLink(owner.pageId)} target="_blank" rel="noreferrer">See their page</a>}
                    {owner.pageFilled && <button type="button" className="text-button" onClick={() => {
                      if (window.confirm(`Remove the pictures and description from ${owner.businessName}'s page? They get a notification and can add others.`)) void send(`/api/admin/shop-owners/${owner.id}/page`, "DELETE", {}, `${owner.businessName}'s page is cleared.`);
                    }}>Clear their page</button>}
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
                      {product.image ? <ProductMedia src={product.image} alt="" loading="lazy" /> : <span />}
                      <span>
                        <b>{product.name}</b>
                        <small>Owner {formatPrice(product.price)} · {product.stock.toLocaleString()} in stock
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
