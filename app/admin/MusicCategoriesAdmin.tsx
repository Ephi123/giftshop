"use client";

import { type FormEvent, useState } from "react";
import { readApiError } from "../components/form";
import { musicCategoryLimit, type MusicCategory } from "../lib/musicCards";

// Admin → Music cards: the categories customers choose songs by, written by the admin.

export default function MusicCategoriesAdmin({ categories, counts, onChanged }: {
  categories: MusicCategory[];
  /** How many songs each category has, by its id. */
  counts: Map<string, number>;
  /** Loads the categories and songs again. */
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [nameAm, setNameAm] = useState("");
  const [renaming, setRenaming] = useState<MusicCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(method: string, path: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/music-categories${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readApiError(response, "The category could not be saved."));
      await onChanged();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The category could not be saved.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await send("POST", "", { name, nameAm })) { setName(""); setNameAm(""); }
  }

  async function rename(event: FormEvent) {
    event.preventDefault();
    if (renaming && await send("PATCH", `/${renaming.id}`, { name: renaming.name, nameAm: renaming.nameAm })) setRenaming(null);
  }

  return (
    <section className="service-fee-box shop-kinds music-categories-admin" aria-label="Music categories">
      <div>
        <p className="eyebrow">Music categories · {categories.length}</p>
        <h2>What customers choose songs by</h2>
        <small>Write your own, such as Love, Birthday, Wedding or Mezmur. A category shows on the shop once a song is in it, in this order.</small>
      </div>
      <form className="shop-kind-add" onSubmit={(event) => void add(event)} noValidate>
        <label className="field-label">New category
          <input value={name} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={musicCategoryLimit} placeholder="e.g. Birthday" />
        </label>
        <label className="field-label">In Amharic <span>OPTIONAL</span>
          <input lang="am" value={nameAm} onChange={(event) => setNameAm(event.target.value)} maxLength={musicCategoryLimit} placeholder="ልደት" />
        </label>
        <button type="submit" className="button button-dark" disabled={busy || !name.trim()}>Add category</button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {categories.length === 0 ? <p className="service-hint">No categories yet.</p> : (
        <ul className="shop-kinds-list">
          {categories.map((category, index) => {
            const songs = counts.get(category.id) ?? 0;
            return (
              <li key={category.id}>
                {renaming?.id === category.id ? (
                  <form className="shop-kind-rename" onSubmit={(event) => void rename(event)}>
                    <input value={renaming.name} onChange={(event) => setRenaming({ ...renaming, name: event.target.value })} maxLength={musicCategoryLimit} aria-label={`New name for ${category.name}`} autoFocus />
                    <input lang="am" value={renaming.nameAm} onChange={(event) => setRenaming({ ...renaming, nameAm: event.target.value })} maxLength={musicCategoryLimit} aria-label={`Amharic name for ${category.name}`} placeholder="በአማርኛ" />
                    <button type="submit" className="button button-dark" disabled={busy || !renaming.name.trim()}>Save</button>
                    <button type="button" className="text-button" onClick={() => setRenaming(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <span><b>{category.name}{category.nameAm && <> · <span lang="am">{category.nameAm}</span></>}</b><small>{songs === 1 ? "1 song" : `${songs} songs`}</small></span>
                    <span className="shop-kind-actions">
                      <button type="button" className="text-button" disabled={busy || index === 0} onClick={() => void send("PATCH", `/${category.id}`, { move: "up" })} aria-label={`Move ${category.name} up`}>↑</button>
                      <button type="button" className="text-button" disabled={busy || index === categories.length - 1} onClick={() => void send("PATCH", `/${category.id}`, { move: "down" })} aria-label={`Move ${category.name} down`}>↓</button>
                      <button type="button" className="text-button" onClick={() => { setError(""); setRenaming(category); }}>Rename</button>
                      <button type="button" className="text-button" disabled={busy} onClick={() => {
                        if (window.confirm(songs ? `Delete “${category.name}”? Its ${songs === 1 ? "song stays" : `${songs} songs stay`} on the shop, without a category.` : `Delete “${category.name}”?`)) void send("DELETE", `/${category.id}`, {});
                      }}>Delete</button>
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
