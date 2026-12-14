"use client";

import { type FormEvent, useEffect, useState } from "react";
import { FieldError, PasswordInput, PasswordStrengthMeter, SubmitButton, readApiError, useFormValidation } from "../components/form";
import { checkAdminFee, clockLabel, customerPrice, mapsLink, serviceLimits, serviceTypes, weekDays, type ServiceForReview } from "../lib/services";
import { Stars } from "../components/ServiceRating";
import { saleIsOn, todayInEthiopia } from "../lib/holidaySale";
import { formatPrice } from "../lib/shop";
import { limits, validateDeliveryAccount } from "../lib/validation";
import { type DocumentsStatus, type OwnerDocument } from "../lib/trust";
import { PapersCheck, paperState } from "./PapersCheck";
import { sellerPolicyVersion } from "../lib/sellerPolicy";

// Admin → Services: create accounts for service owners, and see and control what they offer.

type Owner = {
  id: string; businessName: string; serviceType: string; active: boolean; name: string; phone: string | null; email: string | null;
  waiting: number; done: number; earned: number; fees: number;
  documentsStatus: DocumentsStatus; documentsNote: string | null; policyVersion: string | null; policyAgreedAt: string | null; documents: OwnerDocument[];
  sale: { name: string; percent: number; enabled: boolean; startsOn: string; endsOn: string; all: boolean } | null;
  reviews: { id: string; service: string; name: string; stars: number; text: string | null; hidden: boolean }[];
  services: {
    id: string; name: string; price: number; image: string; isPackage: boolean; isActive: boolean; hidden: boolean;
    adminFee: number; review: "waiting" | "approved" | "not-approved"; reviewNote: string | null;
  }[];
};

const emptyAccount = { name: "", email: "", phone: "", password: "" };
const other = "other";

/** One service waiting for approval: everything the owner entered, the price customers would pay, and the answer. */
function ReviewCard({ service, fee, onDone }: { service: ServiceForReview; fee: number; onDone: (message: string) => void }) {
  const [photo, setPhoto] = useState(0);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function answer(body: Record<string, unknown>, done: string) {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/services/${service.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, version: service.updatedAt }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The service could not be saved."));
      onDone(done);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The service could not be saved.");
      setBusy(false);
    }
  }

  const days = service.openDays.length === 7 ? "Every day" : service.openDays.map((day) => weekDays[day].slice(0, 3)).join(", ");
  return (
    <article className="service-review-card">
      <div className="service-review-photos">
        <img src={service.images[photo] || service.images[0]} alt={service.name} />
        {service.images.length > 1 && <div>{service.images.map((image, index) => (
          <button type="button" key={index} className={photo === index ? "selected" : ""} onClick={() => setPhoto(index)} aria-label={`Photo ${index + 1}`}><img src={image} alt="" /></button>
        ))}</div>}
      </div>
      <div className="service-review-body">
        <p className="eyebrow">{service.changed ? "Changed" : "New"} · {service.serviceType} · {service.businessName}</p>
        <h3>{service.includes.length > 0 && "🎁 "}{service.name}</h3>
        {service.includes.length > 0 && <p><b>Package of:</b> {service.includes.map((part) => part.name).join(" + ")}</p>}
        <p className="service-review-text">{service.description}</p>
        <dl>
          <div><dt>Owner</dt><dd>{service.ownerName} · {service.ownerPhone}</dd></div>
          <div><dt>Place</dt><dd>{service.addressLine1}, {service.region}, {service.city} · <a href={mapsLink(service)} target="_blank" rel="noreferrer">map</a></dd></div>
          {!service.papersOk && <div><dt>Papers</dt><dd>Not accepted yet: customers see it once you accept the owner's papers.</dd></div>}
          <div><dt>Gifts offered</dt><dd>{service.productNames.length ? service.productNames.join(", ") : "None: booked alone"}</dd></div>
          <div><dt>Open</dt><dd>{days}, {clockLabel(service.openFrom)} – {clockLabel(service.openTo)}{service.durationMinutes ? ` · takes ${service.durationMinutes} min` : ""}</dd></div>
        </dl>
        <div className="service-review-price">
          <span>Owner&apos;s price<b>{formatPrice(service.price)}</b></span>
          <span aria-hidden="true">+</span>
          <span>Mesbo adds<b>{formatPrice(fee)}</b></span>
          <span aria-hidden="true">=</span>
          <span>Customers pay<b>{formatPrice(customerPrice(service.price, fee))}</b></span>
        </div>
        {refusing ? (
          <form className="service-review-refuse" onSubmit={(event) => { event.preventDefault(); void answer({ notApproved: reason }, `${service.name} was sent back to ${service.businessName}.`); }}>
            <label className="field-label">What should the owner change?
              <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={2} placeholder="e.g. Use a real photo of your place." />
            </label>
            <div><button type="submit" className="button button-dark" disabled={busy || !reason.trim()}>Send back</button><button type="button" className="text-button" onClick={() => setRefusing(false)}>Cancel</button></div>
          </form>
        ) : (
          <div className="service-review-actions">
            <button type="button" className="button button-dark" disabled={busy} onClick={() => void answer({ approve: true }, `${service.name} is approved: customers pay ${formatPrice(customerPrice(service.price, fee))}.`)}>Approve and publish ✓</button>
            <button type="button" className="button button-outline" disabled={busy} onClick={() => setRefusing(true)}>Don&apos;t approve…</button>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}

/** Approves every waiting service at once. */
function ApproveAll({ services, onDone }: { services: ServiceForReview[]; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false);

  async function approveAll() {
    if (!window.confirm(`Publish all ${services.length} services? Look at the photos and text first.`)) return;
    setBusy(true);
    const left: string[] = [];
    // One by one, each in the version shown here; one the owner just changed stays waiting.
    for (const service of services) {
      const response = await fetch(`/api/admin/services/${service.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approve: true, version: service.updatedAt }),
      }).catch(() => null);
      if (!response?.ok) left.push(service.name);
    }
    setBusy(false);
    const approved = services.length - left.length;
    onDone(left.length
      ? `${approved} approved. Still waiting (changed by the owner just now, or not saved): ${left.join(", ")}.`
      : `All ${approved} services are approved and published.`);
  }

  return (
    <div className="service-approve-all">
      <span>All {services.length} look right?</span>
      <button type="button" className="button button-dark" disabled={busy} onClick={() => void approveAll()}>{busy ? "Approving…" : `Approve all ${services.length} ✓`}</button>
    </div>
  );
}

/** A new temporary password for a service owner; shown once, for the admin to give them privately. */
export function OwnerPassword({ owner, base = "/api/admin/service-owners" }: {
  owner: { id: string; businessName: string; name: string; email: string | null; phone: string | null };
  /** The admin route for this kind of owner. */
  base?: string;
}) {
  const [given, setGiven] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function reset() {
    setError("");
    if (!window.confirm(`Reset the password of ${owner.businessName}? Their old password stops working, and you get a new temporary one to give them.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`${base}/${owner.id}/password`, { method: "POST" });
      if (!response.ok) throw new Error(await readApiError(response, "The password could not be reset."));
      const result = await response.json() as { temporaryPassword: string };
      setGiven(result.temporaryPassword);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The password could not be reset.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!given && <button type="button" className="text-button" disabled={busy} onClick={() => void reset()}>{busy ? "Resetting…" : "Reset password"}</button>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {given && (
        <div className="admin-temporary-password" role="status">
          <b>New temporary password for {owner.businessName}</b>
          <code>{given}</code>
          <span>Give it to {owner.name} privately ({owner.email || owner.phone}). They must choose their own the next time they sign in. It isn&apos;t shown again after you leave this page. <button type="button" className="text-button" onClick={() => setGiven("")}>Done</button></span>
        </div>
      )}
    </>
  );
}

/** What Mesbo adds to every service: one amount, and every price changes with it. */
function MesboFee({ fee, count, onSaved }: { fee: number; count: number; onSaved: (fee: number) => void }) {
  const [value, setValue] = useState(String(fee));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const amount = value.trim() === "" ? null : checkAdminFee(Number(value));

  async function save() {
    setError("");
    if (amount === null) return setError("Enter what Mesbo adds in birr: 0 or more.");
    if (count > 0 && !window.confirm(`Mesbo will add ${formatPrice(amount)} to every service, so the price of all ${count} approved services changes now. Bookings already made keep their price.`)) return;
    setSaved("");
    setBusy(true);
    try {
      const response = await fetch("/api/admin/service-fee", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adminFee: amount }) });
      if (!response.ok) throw new Error(await readApiError(response, "Mesbo's amount could not be saved."));
      setSaved(`Saved. Mesbo now adds ${formatPrice(amount)} to every service.`);
      onSaved(amount);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Mesbo's amount could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="service-fee-box" onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
      <div>
        <p className="eyebrow">Mesbo&apos;s amount</p>
        <label htmlFor="mesbo-service-fee">Mesbo adds to every service (birr)</label>
        <small>Customers pay the owner&apos;s price plus this. Change it and every service&apos;s price changes at once. Example: owner 1,500 + {formatPrice(amount ?? fee)} = {formatPrice(customerPrice(1500, amount ?? fee))}.</small>
      </div>
      <div>
        <input id="mesbo-service-fee" type="number" inputMode="decimal" min="0" step="any" value={value} onChange={(event) => { setValue(event.target.value); setSaved(""); }} />
        <button type="submit" className="button button-dark" disabled={busy || amount === fee}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="admin-notice" role="status">{saved}</p>}
    </form>
  );
}

/** A list of common kinds, or one typed by the admin. */
function ServiceTypeField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [typing, setTyping] = useState(value !== "" && !serviceTypes.includes(value));
  return (
    <label className="field-label">Kind of service
      <select value={typing ? other : value} onChange={(event) => { setTyping(event.target.value === other); onChange(event.target.value === other ? "" : event.target.value); }}>
        <option value="">Choose one</option>
        {serviceTypes.map((type) => <option value={type} key={type}>{type}</option>)}
        <option value={other}>Other…</option>
      </select>
      {typing && <input value={value} onChange={(event) => onChange(event.target.value)} maxLength={serviceLimits.serviceType.max} placeholder="Type the kind of service" aria-label="Kind of service" />}
    </label>
  );
}

export default function ServicesAdmin({ onChange }: { onChange?: () => void } = {}) {
  const [owners, setOwners] = useState<Owner[] | null>(null);
  const [waiting, setWaiting] = useState<ServiceForReview[]>([]);
  const [fee, setFee] = useState<number | null>(null);
  const [account, setAccount] = useState(emptyAccount);
  const [businessName, setBusinessName] = useState("");
  const [serviceType, setServiceType] = useState("");
  // A new one after each created account, so the kind starts empty again.
  const [formKey, setFormKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ id: string; businessName: string; serviceType: string } | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const accountForm = useFormValidation(account, validateDeliveryAccount);

  async function refresh() {
    const response = await fetch("/api/admin/service-owners", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "Service owners could not be loaded."));
    setOwners(await response.json() as Owner[]);
    const reviews = await fetch("/api/admin/services", { cache: "no-store" });
    if (reviews.ok) setWaiting(await reviews.json() as ServiceForReview[]);
    const mesbo = await fetch("/api/admin/service-fee", { cache: "no-store" });
    if (mesbo.ok) setFee((await mesbo.json() as { adminFee: number }).adminFee);
  }
  useEffect(() => {
    refresh().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Service owners could not be loaded."));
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
    if (businessName.trim().length < serviceLimits.businessName.min) return setError("Enter the business name (2–80 characters).");
    if (serviceType.trim().length < serviceLimits.serviceType.min) return setError("Choose or type the kind of service (2–40 characters).");
    setCreating(true);
    const created = await send("/api/admin/service-owners", "POST", { ...account, businessName, serviceType },
      `Account for ${businessName.trim()} created. Give them the email and temporary password privately: they sign in, choose their own password, and add their services.`);
    setCreating(false);
    if (!created) return;
    setAccount(emptyAccount);
    setBusinessName("");
    setServiceType("");
    setFormKey((current) => current + 1);
    accountForm.reset();
  }

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (owners || []).filter((owner) => {
    const text = [owner.businessName, owner.serviceType, owner.name, owner.phone, owner.email, ...owner.services.map((service) => service.name)].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const papersWaiting = (owners || []).filter((owner) => owner.documentsStatus === "waiting");
  const refreshWith = (message: string) => { setNotice(message); onChange?.(); void refresh().catch(() => undefined); };
  const field = (name: keyof typeof emptyAccount) => ({
    value: account[name],
    onChange: (event: { target: { value: string } }) => setAccount({ ...account, [name]: event.target.value }),
    ...accountForm.field(name, "owner"),
  });

  return (
    <div className="admin-delivery-people services-admin">
      {fee !== null && <MesboFee fee={fee} count={(owners || []).reduce((sum, owner) => sum + owner.services.filter((service) => service.review === "approved").length, 0)}
        onSaved={(amount) => { setFee(amount); void refresh().catch(() => undefined); }} />}
      {fee !== null && waiting.length > 0 && (
        <section className="service-reviews-waiting" aria-label="Services waiting for approval">
          <p className="eyebrow">Waiting for your approval · {waiting.length}</p>
          <h2>Check and publish</h2>
          <p className="service-hint">Customers see a service only after you approve it. They pay the owner&apos;s price plus Mesbo&apos;s {formatPrice(fee)}; the owner&apos;s own sale only lowers their part.</p>
          {notice && <p className="admin-notice" role="status">{notice}</p>}
          {waiting.length > 1 && <ApproveAll key={waiting.map((service) => service.updatedAt).join()} services={waiting} onDone={(message) => { setNotice(message); void refresh().catch(() => undefined); }} />}
          {waiting.map((service) => <ReviewCard key={`${service.id}-${service.updatedAt}`} service={service} fee={fee} onDone={(message) => { setNotice(message); void refresh().catch(() => undefined); }} />)}
        </section>
      )}
      {papersWaiting.length > 0 && (
        <section className="service-reviews-waiting" aria-label="Papers to check">
          <p className="eyebrow">Papers to check · {papersWaiting.length}</p>
          <h2>Business licences and national IDs</h2>
          <p className="service-hint">A service owner can add services, and customers can book them, only after you accept their papers. Check the names match, and that the licence is for the service they offer.</p>
          {papersWaiting.map((owner) => (
            <article className="service-review-card shop-papers-card" key={owner.id}>
              <p className="eyebrow">{owner.serviceType} · {owner.name} · {owner.phone}</p>
              <h3>{owner.businessName}</h3>
              <PapersCheck owner={owner} base="/api/admin/service-owners" sells="services" onDone={refreshWith} />
            </article>
          ))}
        </section>
      )}
      <form className="delivery-account-form" onSubmit={(event) => void create(event)} noValidate>
        <p className="eyebrow">Services</p>
        <h2>Create a service owner account</h2>
        <div className="form-pair">
          <label className="field-label">Business name
            <input value={businessName} onChange={(event) => setBusinessName(event.target.value)} maxLength={serviceLimits.businessName.max} autoComplete="off" placeholder="e.g. Selam Spa" />
          </label>
          <ServiceTypeField key={formKey} value={serviceType} onChange={setServiceType} />
        </div>
        <div className="form-pair">
          <label className="field-label">Owner&apos;s full name
            <input {...field("name")} maxLength={limits.personName.max} autoComplete="off" />
            <FieldError idPrefix="owner" name="name" message={accountForm.errors.name} />
          </label>
          <label className="field-label">Email
            <input type="email" {...field("email")} autoComplete="off" />
            <FieldError idPrefix="owner" name="email" message={accountForm.errors.email} />
          </label>
        </div>
        <div className="form-pair">
          <label className="field-label">Phone number (bookings are texted here)
            <input type="tel" inputMode="tel" {...field("phone")} placeholder="0912 345 678" autoComplete="off" />
            <FieldError idPrefix="owner" name="phone" message={accountForm.errors.phone} />
          </label>
          <label className="field-label">Temporary password
            <PasswordInput {...field("password")} autoComplete="new-password" />
            <PasswordStrengthMeter value={account.password} />
            <FieldError idPrefix="owner" name="password" message={accountForm.errors.password} />
          </label>
        </div>
        {error && <p className="form-error form-error-banner" role="alert">{error}</p>}
        {notice && <p className="admin-notice" role="status">{notice}</p>}
        <SubmitButton busy={creating} busyLabel="Creating…">Create service owner</SubmitButton>
      </form>

      {owners === null ? !error && <p>Loading…</p> : owners.length === 0 ? (
        <div className="orders-empty"><h3>No service owners yet.</h3><p>Create the first account above. Their services then show on the shop.</p></div>
      ) : (
        <>
          <div className="admin-search" role="search">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by business, kind, person, phone or service" aria-label="Search service owners" />
            {search && <button type="button" className="text-button" onClick={() => setSearch("")}>Clear</button>}
          </div>
          {shown.length === 0 && <p className="word-card-empty">No service owners match.</p>}
          {shown.map((owner) => (
            <article className="service-owner-card" key={owner.id}>
              {editing?.id === owner.id ? (
                <form className="service-owner-edit" onSubmit={(event) => {
                  event.preventDefault();
                  void send("/api/admin/service-owners", "PATCH", editing, "Saved.").then((saved) => { if (saved) setEditing(null); });
                }}>
                  <label className="field-label">Business name
                    <input value={editing.businessName} onChange={(event) => setEditing({ ...editing, businessName: event.target.value })} maxLength={serviceLimits.businessName.max} />
                  </label>
                  <ServiceTypeField value={editing.serviceType} onChange={(value) => setEditing({ ...editing, serviceType: value })} />
                  <button type="submit" className="button button-dark">Save</button>
                  <button type="button" className="button button-outline" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <div className="service-owner-top">
                  <div>
                    <p>{owner.active ? "ACTIVE" : "TURNED OFF · SERVICES HIDDEN"} · {owner.serviceType.toUpperCase()}</p>
                    <h3>{owner.businessName}</h3>
                    <span>{owner.name} · {owner.phone}{owner.email ? ` · ${owner.email}` : ""}</span>
                    <span className="shop-owner-trust"><b className={`paper-${owner.documentsStatus}`}>{paperState[owner.documentsStatus]}</b> · {owner.policyVersion === sellerPolicyVersion && owner.policyAgreedAt ? `agreed to the seller policy on ${new Date(owner.policyAgreedAt).toLocaleDateString([], { dateStyle: "medium" })}` : owner.policyVersion ? "agreed to an older seller policy" : "hasn't agreed to the seller policy yet"}{owner.documentsStatus !== "approved" && " · their services are hidden until you accept them"}</span>
                    <span><b>{owner.waiting}</b> booked · <b>{owner.done}</b> finished · finished services worth <b>{formatPrice(owner.earned)}</b> to them{owner.fees > 0 && <> and <b>{formatPrice(owner.fees)}</b> to Mesbo</>}</span>
                    {owner.sale && owner.sale.enabled && owner.sale.endsOn >= todayInEthiopia() && <span>🏷 Their own sale: <b>{owner.sale.name}, {owner.sale.percent}% off</b> {owner.sale.all ? "all services" : "some services"} · {saleIsOn(owner.sale, todayInEthiopia()) ? `on now, until ${owner.sale.endsOn}` : `from ${owner.sale.startsOn} to ${owner.sale.endsOn}`}</span>}
                  </div>
                  <div className="service-owner-actions">
                    <button type="button" className="text-button" onClick={() => setEditing({ id: owner.id, businessName: owner.businessName, serviceType: owner.serviceType })}>Edit</button>
                    <button type="button" className={`button ${owner.active ? "button-outline" : "button-dark"}`} onClick={() => void send("/api/admin/service-owners", "PATCH", { id: owner.id, active: !owner.active }, `${owner.businessName} is ${owner.active ? "turned off: customers no longer see their services" : "active again"}.`)}>
                      {owner.active ? "Turn off" : "Turn on"}
                    </button>
                  </div>
                </div>
              )}
              <div className="service-owner-account"><OwnerPassword owner={owner} /></div>
              {owner.documentsStatus !== "waiting" && owner.documents.length > 0 && (
                <details className="shop-owner-papers">
                  <summary>Papers{owner.documentsStatus === "not-approved" && owner.documentsNote ? ` · sent back: ${owner.documentsNote}` : ""}</summary>
                  <PapersCheck owner={owner} base="/api/admin/service-owners" sells="services" onDone={refreshWith} />
                </details>
              )}
              {owner.services.length === 0 ? <small>No services added yet.</small> : (
                <ul>
                  {owner.services.map((service) => (
                    <li key={service.id}>
                      <img src={service.image} alt="" loading="lazy" />
                      <span>
                        <b>{service.isPackage ? "🎁 " : ""}{service.name}</b>
                        <small>Owner {formatPrice(service.price)}{service.review === "approved" ? ` + Mesbo ${formatPrice(service.adminFee)} = ${formatPrice(customerPrice(service.price, service.adminFee))}` : ""}
                          {service.review === "waiting" ? " · waiting for your approval" : service.review === "not-approved" ? ` · sent back: ${service.reviewNote}` : service.hidden ? " · hidden by you" : service.isActive ? "" : " · not shown by the owner"}</small>
                      </span>
                      <button type="button" className="text-button" onClick={() => void send(`/api/admin/services/${service.id}`, "PATCH", { hidden: !service.hidden }, `${service.name} is ${service.hidden ? "shown again" : "hidden from customers"}.`)}>
                        {service.hidden ? "Show" : "Hide"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {owner.reviews.length > 0 && (
                <details className="service-owner-reviews">
                  <summary>Ratings ({owner.reviews.length})</summary>
                  <ul>
                    {owner.reviews.map((review) => (
                      <li key={review.id}>
                        <span><b><Stars count={review.stars} /> {review.name} · {review.service}</b>{review.text && <small>{review.text}</small>}{review.hidden && <small>Hidden by you, and not counted</small>}</span>
                        <button type="button" className="text-button" onClick={() => void send(`/api/admin/service-reviews/${review.id}`, "PATCH", { hidden: !review.hidden }, review.hidden ? "The rating is shown again." : "The rating is hidden from customers.")}>{review.hidden ? "Show" : "Hide"}</button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          ))}
        </>
      )}
    </div>
  );
}
