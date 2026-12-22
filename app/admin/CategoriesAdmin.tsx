"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";

// Admin → Categories: the shop's categories, for Mesob's products and shop owners' kinds of
// product. Add, rename, or delete one; a used one first moves its products and shop owners.

type Category = { id: string; name: string; owners: number; ownerProducts: number; shopProducts: number; unused: boolean };

const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const uses = (category: Category) => category.unused ? "Not used yet" : [
  category.shopProducts ? plural(category.shopProducts, "Mesob product", "Mesob products") : "",
  category.ownerProducts ? plural(category.ownerProducts, "shop owner product", "shop owner products") : "",
  category.owners ? plural(category.owners, "shop owner", "shop owners") : "",
].filter(Boolean).join(" · ") || "Used by past products";

export default function CategoriesAdmin() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // Deleting a used category: where its products and shop owners go.
  const [deleting, setDeleting] = useState<{ id: string; moveTo: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const response = await fetch("/api/admin/shop-categories", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The categories could not be loaded."));
    setCategories(await response.json() as Category[]);
  }
  useEffect(() => { void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The categories could not be loaded.")); }, []);

  async function send(method: string, body: unknown, done: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/shop-categories", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readApiError(response, "The change could not be saved."));
      setNotice(done);
      await load();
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
    if (clean.length < 2) return setError("Enter the category's name (2–40 characters).");
    if (await send("POST", { name: clean }, `"${clean}" added. Choose it for products and shop owners.`)) setName("");
  }

  const clear = () => { setError(""); setNotice(""); };

  return (
    <section className="categories-admin" aria-label="Categories">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Categories{categories ? ` · ${categories.length}` : ""}</p>
          <h2>What the shop sells</h2>
          <p>Customers choose these above the products. Each product is in one category, and each shop owner sells one.</p>
        </div>
      </div>
      <form className="shop-kind-add" onSubmit={(event) => void add(event)} noValidate>
        <label className="field-label">New category
          <input value={name} onChange={(event) => { setName(event.target.value); clear(); }} maxLength={40} placeholder="e.g. Handmade baskets" />
        </label>
        <button type="submit" className="button button-dark" disabled={busy || name.trim().length < 2}>Add category <span>+</span></button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {categories === null ? !error && <p className="word-card-empty">Loading categories…</p> : categories.length === 0 ? <p className="service-hint">No categories yet. Add the first one above.</p> : (
        <ul className="shop-kinds-list">
          {categories.map((category) => {
            const others = categories.filter((other) => other.id !== category.id);
            return (
              <li key={category.id}>
                {renaming?.id === category.id ? (
                  <form className="shop-kind-rename" onSubmit={(event) => {
                    event.preventDefault();
                    void send("PATCH", renaming, "Renamed.").then((saved) => { if (saved) setRenaming(null); });
                  }}>
                    <input value={renaming.name} onChange={(event) => setRenaming({ ...renaming, name: event.target.value })} maxLength={40} aria-label={`New name for ${category.name}`} autoFocus />
                    <button type="submit" className="button button-dark" disabled={busy}>Save</button>
                    <button type="button" className="text-button" onClick={() => setRenaming(null)}>Cancel</button>
                  </form>
                ) : deleting?.id === category.id ? (
                  <form className="category-delete" onSubmit={(event) => {
                    event.preventDefault();
                    const target = others.find((other) => other.id === deleting.moveTo);
                    if (!target) return setError("Choose where its products go.");
                    void send("DELETE", { id: category.id, moveTo: target.id }, `"${category.name}" deleted. Its products and shop owners are now in "${target.name}".`)
                      .then((done) => { if (done) setDeleting(null); });
                  }}>
                    <span><b>Delete {category.name}</b><small>{uses(category)}. Move them to:</small></span>
                    <select value={deleting.moveTo} onChange={(event) => setDeleting({ ...deleting, moveTo: event.target.value })} aria-label="Move its products to">
                      <option value="" disabled>Choose a category</option>
                      {others.map((other) => <option value={other.id} key={other.id}>{other.name}</option>)}
                    </select>
                    <button type="submit" className="button button-dark" disabled={busy || !deleting.moveTo}>Move and delete</button>
                    <button type="button" className="text-button" onClick={() => setDeleting(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <span><b>{category.name}</b><small>{uses(category)}</small></span>
                    <span className="shop-kind-actions">
                      <button type="button" className="text-button" onClick={() => { setRenaming({ id: category.id, name: category.name }); setDeleting(null); clear(); }}>Rename</button>
                      <button type="button" className="text-button danger" disabled={busy || (!category.unused && others.length === 0)} onClick={() => {
                        clear();
                        setRenaming(null);
                        if (category.unused) {
                          if (window.confirm(`Delete "${category.name}"?`)) void send("DELETE", { id: category.id }, `"${category.name}" deleted.`);
                        } else setDeleting({ id: category.id, moveTo: "" });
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
