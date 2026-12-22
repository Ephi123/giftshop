"use client";

import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readApiError } from "../components/form";
import { am } from "../lib/i18n/am";
import { type Bilingual, emptyLook, homeColorGroups, homeImageSlots, type HomeImageSlot, type HomeLook, lookLimits, type LookPreviewMessage } from "../lib/homeLook";
import { homeTextGroups } from "../lib/homeTexts";
import { compressImage } from "./uploadPicture";

// Admin → Home page: looks for the home page, one per event (Genna, Valentine's…). A look changes any
// of the home page's fixed words (English and Amharic), its pictures and its colours. The preview on
// the right shows the look as it is being made; nothing changes for customers until it is saved and
// put on the home page.

type Row = { id: string; name: string; live: boolean; updatedAt: string; look: HomeLook };
type Draft = { id: string | null; name: string; look: HomeLook };
const empty: Bilingual = { en: "", am: "" };
const changes = (look: HomeLook) => Object.keys(look.texts).length + Object.keys(look.images).length + Object.keys(look.colors).length;

export default function HomeLooksAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/home-looks", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The looks could not be loaded."));
    setRows((await response.json() as { looks: Row[] }).looks);
  }, []);
  useEffect(() => { load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The looks could not be loaded.")); }, [load]);

  async function act(run: () => Promise<Response>, done: string, fallback: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await run();
      if (!response.ok) throw new Error(await readApiError(response, fallback));
      setNotice(done);
      await load();
      return await response.json().catch(() => ({})) as { id?: string };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const putLive = (id: string, name: string) => act(() => fetch(`/api/admin/home-looks/${id}`, json("PATCH", { live: true })), `“${name}” is on the home page now.`, "The home page could not be changed.");

  async function save(goLive: boolean) {
    if (!draft) return;
    if (!draft.name.trim()) return setError("Give the look a name, e.g. Genna.");
    const body = { name: draft.name, look: draft.look };
    const result = await act(
      () => draft.id ? fetch(`/api/admin/home-looks/${draft.id}`, json("PUT", body)) : fetch("/api/admin/home-looks", json("POST", body)),
      goLive ? "Saved." : `Saved “${draft.name}”. Customers don't see it until you put it on the home page.`,
      "The look could not be saved.",
    );
    if (!result) return;
    const id = draft.id ?? result.id;
    if (goLive && id) await putLive(id, draft.name);
    setDraft(null);
  }

  if (draft) return <LookEditor draft={draft} onChange={setDraft} busy={busy} error={error} onSave={(live) => void save(live)} onCancel={() => { setDraft(null); setError(""); }} />;

  const live = rows?.find((row) => row.live);
  return (
    <section className="looks-admin">
      <p className="support-note">Make a look for each event (Genna, Timkat, Valentine&rsquo;s, a big sale…): change any word on the home page, its pictures and its colours, and see it in a preview before customers do. Put one on the home page when its day comes, and the built-in look back afterwards.</p>
      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      <div className="looks-grid">
        <article className={`look-card${live ? "" : " live"}`}>
          <div className="look-swatch look-swatch-builtin" aria-hidden="true"><span /><span /><span /></div>
          <h3>Built-in look</h3>
          <p>Mesob&rsquo;s own words, pictures and colours.</p>
          {live ? <button type="button" className="button button-outline" disabled={busy} onClick={() => void act(() => fetch("/api/admin/home-looks", json("PATCH", { live: null })), "The built-in look is on the home page again.", "The home page could not be changed.")}>Put back on the home page</button>
            : <span className="look-live">● On the home page</span>}
        </article>
        {rows?.map((row) => (
          <article key={row.id} className={`look-card${row.live ? " live" : ""}`}>
            <div className="look-swatch" aria-hidden="true">
              {[row.look.colors.pageBg || "#f8f7f2", row.look.colors.accent || "#314b3e", row.look.colors.text || "#232722"].map((color, index) => <span key={index} style={{ background: color }} />)}
            </div>
            <h3>{row.name}</h3>
            <p>{changes(row.look)} change{changes(row.look) === 1 ? "" : "s"} · saved {new Date(row.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</p>
            {row.live ? <span className="look-live">● On the home page</span>
              : <button type="button" className="button button-dark" disabled={busy} onClick={() => void putLive(row.id, row.name)}>Put on the home page</button>}
            <div className="look-card-actions">
              <button type="button" className="text-button" onClick={() => { setNotice(""); setDraft({ id: row.id, name: row.name, look: row.look }); }}>Edit &amp; preview</button>
              <button type="button" className="text-button" onClick={() => { setNotice(""); setDraft({ id: null, name: `${row.name} (copy)`.slice(0, lookLimits.name), look: row.look }); }}>Copy</button>
              {!row.live && <button type="button" className="text-button danger" disabled={busy} onClick={() => { if (window.confirm(`Delete “${row.name}”?`)) void act(() => fetch(`/api/admin/home-looks/${row.id}`, { method: "DELETE" }), `Deleted “${row.name}”.`, "The look could not be deleted."); }}>Delete</button>}
            </div>
          </article>
        ))}
        <button type="button" className="look-card look-new" onClick={() => { setNotice(""); setDraft({ id: null, name: "", look: emptyLook() }); }}>
          <span aria-hidden="true">+</span><b>New look</b><small>Starts from the built-in look</small>
        </button>
      </div>
      {rows === null && !error && <p className="support-note">Loading…</p>}
    </section>
  );
}

function LookEditor({ draft, onChange, busy, error, onSave, onCancel }: {
  draft: Draft; onChange: (draft: Draft) => void; busy: boolean; error: string; onSave: (live: boolean) => void; onCancel: () => void;
}) {
  const [tab, setTab] = useState<"words" | "pictures" | "colors">("words");
  const [width, setWidth] = useState<"computer" | "phone">("computer");
  const frame = useRef<HTMLIFrameElement>(null);
  const look = draft.look;
  const setLook = (next: HomeLook) => onChange({ ...draft, look: next });

  // The preview frame shows the home page with this look; it says when it is ready to be sent one.
  const send = useCallback(() => {
    const message: LookPreviewMessage = { type: "mesob-home-look", look };
    frame.current?.contentWindow?.postMessage(message, window.location.origin);
  }, [look]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow && (event.data as { type?: string })?.type === "mesob-home-look-ready") send();
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [send]);
  useEffect(() => { const timer = window.setTimeout(send, 150); return () => window.clearTimeout(timer); }, [send]);

  return (
    <section className="look-editor">
      <div className="look-editor-head">
        <button type="button" className="text-button" onClick={onCancel}>← All looks</button>
        <label className="field-label look-name">Name of the look
          <input value={draft.name} maxLength={lookLimits.name} placeholder="e.g. Genna 2027" onChange={(event) => onChange({ ...draft, name: event.target.value })} />
        </label>
      </div>
      <div className="look-editor-body">
        <div className="look-editor-controls">
          <div className="order-filter" role="group" aria-label="What to change">
            {([["words", `Words (${Object.keys(look.texts).length})`], ["pictures", `Pictures (${Object.keys(look.images).length})`], ["colors", `Colours (${Object.keys(look.colors).length})`]] as const).map(([id, label]) => (
              <button type="button" key={id} className={tab === id ? "selected" : ""} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          {tab === "words" ? <WordsTab look={look} onChange={setLook} /> : tab === "pictures" ? <PicturesTab look={look} onChange={setLook} /> : <ColorsTab look={look} onChange={setLook} />}
        </div>
        <div className="look-preview">
          <div className="look-preview-bar">
            <b>Preview</b><span>Only you see this until you save and put it on the home page.</span>
            <div className="order-filter" role="group" aria-label="Preview size">
              <button type="button" className={width === "computer" ? "selected" : ""} aria-pressed={width === "computer"} onClick={() => setWidth("computer")}>Computer</button>
              <button type="button" className={width === "phone" ? "selected" : ""} aria-pressed={width === "phone"} onClick={() => setWidth("phone")}>Phone</button>
            </div>
          </div>
          <div className={`look-preview-frame look-preview-${width}`}>
            <iframe ref={frame} src="/?look-preview=1" title="Preview of the home page with this look" onLoad={send} />
          </div>
        </div>
      </div>
      {error && <p className="portal-error" role="alert">{error}</p>}
      <div className="look-editor-save">
        <button type="button" className="button button-dark" disabled={busy} onClick={() => onSave(true)}>{busy ? "Saving…" : "Save and put on the home page"}</button>
        <button type="button" className="button button-outline" disabled={busy} onClick={() => onSave(false)}>Save for later</button>
        <button type="button" className="text-button" onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

function WordsTab({ look, onChange }: { look: HomeLook; onChange: (look: HomeLook) => void }) {
  const [search, setSearch] = useState("");
  const [onlyChanged, setOnlyChanged] = useState(false);
  const words = search.trim().toLowerCase();
  const groups = useMemo(() => homeTextGroups.map((group) => ({
    ...group,
    keys: group.keys.filter((key) => (!onlyChanged || look.texts[key])
      && (!words || key.toLowerCase().includes(words) || (am[key] ?? "").includes(search.trim()) || `${look.texts[key]?.en ?? ""} ${look.texts[key]?.am ?? ""}`.toLowerCase().includes(words))),
  })).filter((group) => group.keys.length), [look.texts, onlyChanged, words, search]);
  const set = (key: string, lang: keyof Bilingual, value: string) => {
    const next = { ...(look.texts[key] ?? empty), [lang]: value };
    const texts = { ...look.texts };
    if (next.en || next.am) texts[key] = next; else delete texts[key];
    onChange({ ...look, texts });
  };
  return (
    <div className="look-words">
      <div className="look-words-tools">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find words on the home page…" aria-label="Find words" />
        <label className="look-check"><input type="checkbox" checked={onlyChanged} onChange={(event) => setOnlyChanged(event.target.checked)} /> Only what I changed</label>
      </div>
      <p className="support-note">Leave a box empty to keep the words shown in grey. Words in braces, like {"{count}"}, are filled in by the shop: keep them.</p>
      {groups.length === 0 && <p className="support-note">Nothing found.</p>}
      {groups.map((group) => (
        <details key={group.id} className="look-group" open={Boolean(words) || onlyChanged || group.id === "hero"}>
          <summary>{group.label} <small>{group.keys.filter((key) => look.texts[key]).length || ""}</small></summary>
          {group.keys.map((key) => {
            const value = look.texts[key] ?? empty;
            const long = key.length > 70;
            const Box = long ? "textarea" : "input";
            return (
              <div key={key} className={`look-word${look.texts[key] ? " changed" : ""}`}>
                <label>
                  <span>English</span>
                  <Box value={value.en} maxLength={lookLimits.text} placeholder={key} rows={long ? 3 : undefined} onChange={(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, "en", event.target.value)} />
                </label>
                <label>
                  <span>Amharic</span>
                  <Box lang="am" value={value.am} maxLength={lookLimits.text} placeholder={am[key] ?? key} rows={long ? 3 : undefined} onChange={(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, "am", event.target.value)} />
                </label>
                {look.texts[key] && <button type="button" className="text-button" onClick={() => { const texts = { ...look.texts }; delete texts[key]; onChange({ ...look, texts }); }}>Undo</button>}
              </div>
            );
          })}
        </details>
      ))}
    </div>
  );
}

function PicturesTab({ look, onChange }: { look: HomeLook; onChange: (look: HomeLook) => void }) {
  const [error, setError] = useState("");
  async function pick(slot: HomeImageSlot, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    try {
      const url = await compressImage(file);
      onChange({ ...look, images: { ...look.images, [slot]: { url, alt: look.images[slot]?.alt ?? empty } } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The picture could not be added.");
    }
  }
  const setAlt = (slot: HomeImageSlot, lang: keyof Bilingual, value: string) => {
    const image = look.images[slot];
    if (image) onChange({ ...look, images: { ...look.images, [slot]: { ...image, alt: { ...image.alt, [lang]: value } } } });
  };
  return (
    <div className="look-pictures">
      {error && <p className="portal-error" role="alert">{error}</p>}
      {homeImageSlots.map((slot) => {
        const image = look.images[slot.id];
        return (
          <div key={slot.id} className="look-picture">
            <img src={image?.url || slot.fallback} alt="" />
            <div>
              <h4>{slot.label}</h4>
              <p className="support-note">{slot.hint}</p>
              <div className="look-picture-actions">
                <label className="button button-outline">{image ? "Choose another" : "Choose a picture"}<input type="file" accept="image/*" hidden onChange={(event) => void pick(slot.id, event)} /></label>
                {image && <button type="button" className="text-button" onClick={() => { const images = { ...look.images }; delete images[slot.id]; onChange({ ...look, images }); }}>Use the built-in one</button>}
              </div>
              {image && (
                <div className="form-pair">
                  <label className="field-label">What it shows (English)<input value={image.alt.en} maxLength={lookLimits.alt} onChange={(event) => setAlt(slot.id, "en", event.target.value)} /></label>
                  <label className="field-label">What it shows (Amharic)<input lang="am" value={image.alt.am} maxLength={lookLimits.alt} onChange={(event) => setAlt(slot.id, "am", event.target.value)} /></label>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ColorsTab({ look, onChange }: { look: HomeLook; onChange: (look: HomeLook) => void }) {
  const set = (slot: string, value: string | null) => {
    const colors = { ...look.colors };
    if (value) colors[slot] = value; else delete colors[slot];
    onChange({ ...look, colors });
  };
  return (
    <div className="look-colors">
      <label className="look-check"><input type="checkbox" checked={look.darkToo} onChange={(event) => onChange({ ...look, darkToo: event.target.checked })} /> Use these colours in dark mode too (otherwise dark mode keeps its own)</label>
      {homeColorGroups.map((group) => (
        <fieldset key={group.label} className="look-color-group">
          <legend>{group.label}</legend>
          {group.slots.map((slot) => (
            <div key={slot.id} className={`look-color${look.colors[slot.id] ? " changed" : ""}`}>
              <input type="color" value={look.colors[slot.id] || "#ffffff"} onChange={(event) => set(slot.id, event.target.value)} aria-label={`${group.label}: ${slot.label}`} />
              <span>{slot.label}<small>{look.colors[slot.id] || "Built-in"}</small></span>
              {look.colors[slot.id] && <button type="button" className="text-button" onClick={() => set(slot.id, null)}>Undo</button>}
            </div>
          ))}
        </fieldset>
      ))}
    </div>
  );
}
