"use client";

import { type FormEvent, useEffect, useState } from "react";
import { FieldError, PasswordInput, PasswordStrengthMeter, SubmitButton, readApiError, useFormValidation } from "../components/form";
import { checkAdminFee, clockLabel, customerPrice, mapsLink, serviceLimits, serviceTypes, weekDays, type ServiceForReview } from "../lib/services";
import { Stars } from "../components/ServiceRating";
import { saleIsOn, todayInEthiopia } from "../lib/holidaySale";
import { formatPrice } from "../lib/shop";
import { limits, validateDeliveryAccount } from "../lib/validation";

// Admin → Services: create accounts for service owners, and see and control what they offer.

type Owner = {
  id: string; businessName: string; serviceType: string; active: boolean; name: string; phone: string | null; email: string | null;
  waiting: number; done: number; earned: number; fees: number;
  sale: { name: string; percent: number; enabled: boolean; startsOn: string; endsOn: string; all: boolean } | null;
  reviews: { id: string; service: string; name: string; stars: number; text: string | null; hidden: boolean }[];
  services: {
    id: string; name: string; price: number; image: string; isPackage: boolean; isActive: boolean; hidden: boolean;
    adminFee: number; review: "waiting" | "approved" | "not-approved"; reviewNote: string | null;
  }[];
};

const emptyAccount = { name: "", email: "", phone: "", password: "" };
const other = "other";

/** One service waiting for approval: everything the owner entered, Mesbo's amount, and the answer. */
function ReviewCard({ service, onDone }: { service: ServiceForReview; onDone: (message: string) => void }) {
  const [fee, setFee] = useState(service.adminFee ? String(service.adminFee) : "");
  const [photo, setPhoto] = useState(0);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const amount = fee.trim() === "" ? null : checkAdminFee(Number(fee));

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
          <div><dt>Open</dt><dd>{days}, {clockLabel(service.openFrom)} – {clockLabel(service.openTo)}{service.durationMinutes ? ` · takes ${service.durationMinutes} min` : ""}</dd></div>
        </dl>
        <div className="service-review-price">
          <span>Owner&apos;s price<b>{formatPrice(service.price)}</b></span>
          <span aria-hidden="true">+</span>
          <label>Mesbo adds (birr)<input type="number" inputMode="decimal" min="0" step="any" value={fee} onChange={(event) => setFee(event.target.value)} placeholder="0" /></label>
          <span aria-hidden="true">=</span>
          <span>Customers pay<b>{amount === null ? "—" : formatPrice(customerPrice(service.price, amount))}</b></span>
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
            <button type="button" className="button button-dark" disabled={busy} onClick={() => {
              if (amount === null) return setError("Enter what Mesbo adds in birr: 0 or more.");
              void answer({ approve: true, adminFee: amount }, `${service.name} is approved: customers pay ${formatPrice(customerPrice(service.price, amount))}.`);
            }}>Approve and publish ✓</button>
            <button type="button" className="button button-outline" disabled={busy} onClick={() => setRefusing(true)}>Don&apos;t approve…</button>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}

/** Mesbo's amount on an approved service, changed in place. */
function FeeEditor({ service, onSave }: { service: Owner["services"][number]; onSave: (fee: number) => void }) {
  const [fee, setFee] = useState(String(service.adminFee));
  const amount = checkAdminFee(Number(fee));
  return (
    <form className="service-fee-editor" onSubmit={(event) => { event.preventDefault(); if (amount !== null) onSave(amount); }}>
      <label>Mesbo adds<input type="number" inputMode="decimal" min="0" step="any" value={fee} onChange={(event) => setFee(event.target.value)} aria-label={`What Mesbo adds to ${service.name}`} /></label>
      <span>= {amount === null ? "—" : formatPrice(customerPrice(service.price, amount))}</span>
      <button type="submit" className="text-button" disabled={amount === null || amount === service.adminFee}>Save</button>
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

export default function ServicesAdmin() {
  const [owners, setOwners] = useState<Owner[] | null>(null);
  const [waiting, setWaiting] = useState<ServiceForReview[]>([]);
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
  const field = (name: keyof typeof emptyAccount) => ({
    value: account[name],
    onChange: (event: { target: { value: string } }) => setAccount({ ...account, [name]: event.target.value }),
    ...accountForm.field(name, "owner"),
  });

  return (
    <div className="admin-delivery-people services-admin">
      {waiting.length > 0 && (
        <section className="service-reviews-waiting" aria-label="Services waiting for approval">
          <p className="eyebrow">Waiting for your approval · {waiting.length}</p>
          <h2>Check and publish</h2>
          <p className="service-hint">Customers see a service only after you approve it. They pay the owner&apos;s price plus what Mesbo adds; the owner&apos;s own sale only lowers their part.</p>
          {notice && <p className="admin-notice" role="status">{notice}</p>}
          {waiting.map((service) => <ReviewCard key={`${service.id}-${service.updatedAt}`} service={service} onDone={(message) => { setNotice(message); void refresh().catch(() => undefined); }} />)}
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
              {owner.services.length === 0 ? <small>No services added yet.</small> : (
                <ul>
                  {owner.services.map((service) => (
                    <li key={service.id}>
                      <img src={service.image} alt="" loading="lazy" />
                      <span>
                        <b>{service.isPackage ? "🎁 " : ""}{service.name}</b>
                        <small>Owner {formatPrice(service.price)}{service.review === "approved" ? ` + Mesbo ${formatPrice(service.adminFee)} = ${formatPrice(customerPrice(service.price, service.adminFee))}` : ""}
                          {service.review === "waiting" ? " · waiting for your approval" : service.review === "not-approved" ? ` · sent back: ${service.reviewNote}` : service.hidden ? " · hidden by you" : service.isActive ? "" : " · not shown by the owner"}</small>
                        {service.review === "approved" && <FeeEditor key={service.adminFee} service={service} onSave={(fee) => void send(`/api/admin/services/${service.id}`, "PATCH", { adminFee: fee }, `Mesbo now adds ${formatPrice(fee)} to ${service.name}.`)} />}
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
