"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import SiteFooter from "../components/SiteFooter";
import { readApiError } from "../components/form";
import {
  type Bilingual, checkFooter, defaultFooter, emptyLink, emptyLocation, emptyPhone, type FooterContent,
  footerLimits, socialKinds, socialNames, type SocialKind,
} from "../lib/siteFooter";

// Admin → Footer: what shows under the shop pages: phone numbers, emails, places, social and other
// links, with a live preview. Every text has an English and an optional Amharic version.

function Words({ label, value, onChange, max = footerLimits.text, long = false, hint }: {
  label: string; value: Bilingual; onChange: (value: Bilingual) => void; max?: number; long?: boolean; hint?: string;
}) {
  const Field = long ? "textarea" : "input";
  return (
    <div className="footer-admin-words">
      <span className="footer-admin-label">{label}{hint && <small>{hint}</small>}</span>
      <label><span>English</span>
        <Field value={value.en} maxLength={max} rows={long ? 3 : undefined} onChange={(event) => onChange({ ...value, en: event.target.value })} />
      </label>
      <label><span>Amharic <small>optional</small></span>
        <Field lang="am" value={value.am} maxLength={max} rows={long ? 3 : undefined} onChange={(event) => onChange({ ...value, am: event.target.value })} />
      </label>
    </div>
  );
}

function Remove({ onClick }: { onClick: () => void }) {
  return <button type="button" className="text-button footer-admin-remove" onClick={onClick}>Remove</button>;
}

export default function FooterAdmin() {
  const [saved, setSaved] = useState<FooterContent | null>(null);
  const [draft, setDraft] = useState<FooterContent>(defaultFooter);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/admin/site-footer", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, "The footer could not be loaded."));
        const footer = (await response.json()) as FooterContent;
        setSaved(footer);
        setDraft(footer);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "The footer could not be loaded."));
  }, []);

  const checked = useMemo(() => checkFooter(draft), [draft]);
  const same = saved !== null && JSON.stringify(draft) === JSON.stringify(saved);
  const change = (next: Partial<FooterContent>) => { setDraft((current) => ({ ...current, ...next })); setNotice(""); };
  const update = <K extends "phones" | "emails" | "locations" | "socials" | "links">(key: K, index: number, value: FooterContent[K][number]) =>
    change({ [key]: draft[key].map((item, at) => (at === index ? value : item)) } as Partial<FooterContent>);
  const drop = (key: "phones" | "emails" | "locations" | "socials" | "links", index: number) =>
    change({ [key]: (draft[key] as unknown[]).filter((_, at) => at !== index) } as Partial<FooterContent>);

  async function save(event: FormEvent) {
    event.preventDefault();
    if ("error" in checked) { setError(checked.error); return; }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/site-footer", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
      if (!response.ok) throw new Error(await readApiError(response, "The footer couldn't be saved."));
      const footer = (await response.json()) as FooterContent;
      setSaved(footer);
      setDraft(footer);
      setNotice("Saved. The footer shows on the shop pages now (within a minute).");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The footer couldn't be saved.");
    } finally {
      setBusy(false);
    }
  }

  if (!saved) {
    return <section className="footer-admin">{error ? <p className="form-error" role="alert">{error}</p> : <small>Loading…</small>}</section>;
  }

  return (
    <form className="footer-admin" onSubmit={(event) => void save(event)} noValidate>
      <div className="footer-admin-intro">
        <p className="eyebrow">Footer</p>
        <h3>What shows at the bottom of the shop pages</h3>
        <p>Add as many phone numbers, emails and places as you need. Leave a row empty to drop it. Amharic is optional: without it, the English shows.</p>
      </div>

      <fieldset>
        <legend>Words</legend>
        <Words label="Line under the logo" value={draft.tagline} onChange={(tagline) => change({ tagline })} />
        <Words label="A few words about Mesob" value={draft.about} onChange={(about) => change({ about })} max={footerLimits.about} long hint="optional" />
        <Words label="Last line" value={draft.copyright} onChange={(copyright) => change({ copyright })} hint="the year is added after it" />
      </fieldset>

      <fieldset>
        <legend>Phone numbers <small>{draft.phones.length} of {footerLimits.phones}</small></legend>
        {draft.phones.map((phone, index) => (
          <div key={index} className="footer-admin-row">
            <label className="footer-admin-number">Number
              <input type="tel" inputMode="tel" value={phone.number} placeholder="+251 911 234 567" maxLength={20} onChange={(event) => update("phones", index, { ...phone, number: event.target.value })} />
            </label>
            <Words label="What it's for" hint="e.g. Orders, Support, Bole shop" value={phone.label} max={40} onChange={(label) => update("phones", index, { ...phone, label })} />
            <Remove onClick={() => drop("phones", index)} />
          </div>
        ))}
        {draft.phones.length < footerLimits.phones && <button type="button" className="button button-outline" onClick={() => change({ phones: [...draft.phones, emptyPhone()] })}>+ Add a phone number</button>}
      </fieldset>

      <fieldset>
        <legend>Emails <small>{draft.emails.length} of {footerLimits.emails}</small></legend>
        {draft.emails.map((email, index) => (
          <div key={index} className="footer-admin-row footer-admin-row-single">
            <label>Email
              <input type="email" value={email} placeholder="hello@mesob.et" maxLength={120} onChange={(event) => update("emails", index, event.target.value)} />
            </label>
            <Remove onClick={() => drop("emails", index)} />
          </div>
        ))}
        {draft.emails.length < footerLimits.emails && <button type="button" className="button button-outline" onClick={() => change({ emails: [...draft.emails, ""] })}>+ Add an email</button>}
      </fieldset>

      <fieldset>
        <legend>Places <small>{draft.locations.length} of {footerLimits.locations}</small></legend>
        {draft.locations.map((location, index) => (
          <div key={index} className="footer-admin-row footer-admin-place">
            <Words label="Name" hint="e.g. Bole shop" value={location.name} max={80} onChange={(name) => update("locations", index, { ...location, name })} />
            <Words label="Address" value={location.address} max={200} onChange={(address) => update("locations", index, { ...location, address })} />
            <Words label="Opening hours" hint="optional, e.g. Mon–Sat 8:30–18:00" value={location.hours} max={80} onChange={(hours) => update("locations", index, { ...location, hours })} />
            <label className="footer-admin-url">Map link <small>optional: paste a Google Maps or OpenStreetMap link. Without it, the address is searched.</small>
              <input type="url" value={location.mapUrl} placeholder="https://maps.app.goo.gl/…" maxLength={footerLimits.url} onChange={(event) => update("locations", index, { ...location, mapUrl: event.target.value })} />
            </label>
            <Remove onClick={() => drop("locations", index)} />
          </div>
        ))}
        {draft.locations.length < footerLimits.locations && <button type="button" className="button button-outline" onClick={() => change({ locations: [...draft.locations, emptyLocation()] })}>+ Add a place</button>}
      </fieldset>

      <fieldset>
        <legend>Social media <small>{draft.socials.length} of {footerLimits.socials}</small></legend>
        {draft.socials.map((social, index) => (
          <div key={index} className="footer-admin-row footer-admin-row-single">
            <label>Site
              <select value={social.kind} onChange={(event) => update("socials", index, { ...social, kind: event.target.value as SocialKind })}>
                {socialKinds.map((kind) => <option key={kind} value={kind}>{socialNames[kind]}</option>)}
              </select>
            </label>
            <label>Link
              <input type="url" value={social.url} placeholder="https://t.me/mesob" maxLength={footerLimits.url} onChange={(event) => update("socials", index, { ...social, url: event.target.value })} />
            </label>
            <Remove onClick={() => drop("socials", index)} />
          </div>
        ))}
        {draft.socials.length < footerLimits.socials && <button type="button" className="button button-outline" onClick={() => change({ socials: [...draft.socials, { kind: socialKinds.find((kind) => !draft.socials.some((s) => s.kind === kind)) ?? "website", url: "" }] })}>+ Add a social link</button>}
      </fieldset>

      <fieldset>
        <legend>Other links <small>{draft.links.length} of {footerLimits.links}</small></legend>
        {draft.links.map((link, index) => (
          <div key={index} className="footer-admin-row">
            <Words label="Name" hint="e.g. Help, Delivery & returns" value={link.label} max={60} onChange={(label) => update("links", index, { ...link, label })} />
            <label className="footer-admin-url">Goes to <small>a shop page like /support, or https://…</small>
              <input value={link.url} placeholder="/support" maxLength={footerLimits.url} onChange={(event) => update("links", index, { ...link, url: event.target.value })} />
            </label>
            <Remove onClick={() => drop("links", index)} />
          </div>
        ))}
        {draft.links.length < footerLimits.links && <button type="button" className="button button-outline" onClick={() => change({ links: [...draft.links, emptyLink()] })}>+ Add a link</button>}
      </fieldset>

      <div className="footer-admin-preview">
        <p className="eyebrow">Preview <small>· switch the site language at the top to see the Amharic</small></p>
        <div className="footer-admin-preview-frame">
          <SiteFooter content={"error" in checked ? draft : checked} />
        </div>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && "error" in checked && <p className="form-error" role="alert">{checked.error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      <div className="footer-admin-actions">
        <button type="submit" className="button button-dark" disabled={busy || same}>{busy ? "Saving…" : "Save the footer"}</button>
        <button type="button" className="button button-outline" disabled={same} onClick={() => { setDraft(saved); setError(""); setNotice(""); }}>Undo changes</button>
        <button type="button" className="text-button" onClick={() => change(defaultFooter)}>Start from the built-in footer</button>
      </div>
    </form>
  );
}
