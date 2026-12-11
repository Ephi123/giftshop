"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import {
  emptyWordCard,
  isWordCard,
  wordCardColourNames,
  wordCardColours,
  wordCardLimits,
  type WordCard,
  type WordCardColour,
  type WordCardInput,
} from "../lib/wordCards";

// Admin → Word cards: the cards in "Say it the Ethiopian way" on the shop.
// Customers tap a card to put its words on their gift note.

const SYMBOLS = ["♡", "✿", "✦", "☾", "✺", "✢", "❀", "☀", "★", "✧", "❦", "✤"];

export default function WordCardsAdmin() {
  const [cards, setCards] = useState<WordCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<WordCardInput>(emptyWordCard);
  const [editingId, setEditingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/word-cards?admin=1", { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The word cards could not be loaded."));
      const result: unknown = await response.json();
      setCards(Array.isArray(result) ? result.filter(isWordCard) : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The word cards could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const set = <K extends keyof WordCardInput>(key: K, value: WordCardInput[K]) => setDraft((card) => ({ ...card, [key]: value }));

  function startNew() {
    setEditingId("");
    setDraft(emptyWordCard);
    setError("");
    setNotice("");
    document.getElementById("word-card-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function edit(card: WordCard) {
    const { id, sortOrder: _sortOrder, ...input } = card;
    setEditingId(id);
    setDraft(input);
    setError("");
    setNotice("");
    document.getElementById("word-card-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  async function request(url: string, init: RequestInit, failure: string) {
    const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
    if (!response.ok) throw new Error(await readApiError(response, failure));
    return response;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!draft.word.trim()) return setError("Give the card a title word.");
    if (!draft.note.trim()) return setError("Write the words that go on the gift note.");
    setSaving(true);
    try {
      await request(editingId ? `/api/word-cards/${editingId}` : "/api/word-cards", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(draft),
      }, "The card could not be saved.");
      setNotice(editingId ? `Saved “${draft.word}”.` : `Added “${draft.word}”. It's now on the shop.`);
      setEditingId("");
      setDraft(emptyWordCard);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The card could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(card: WordCard) {
    setError("");
    try {
      const { id, sortOrder: _sortOrder, ...input } = card;
      await request(`/api/word-cards/${id}`, { method: "PATCH", body: JSON.stringify({ ...input, active: !card.active }) }, "The card could not be changed.");
      setNotice(card.active ? `“${card.word}” is hidden from the shop.` : `“${card.word}” is on the shop again.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The card could not be changed.");
    }
  }

  async function move(card: WordCard, direction: "up" | "down") {
    setError("");
    try {
      await request(`/api/word-cards/${card.id}`, { method: "PATCH", body: JSON.stringify({ move: direction }) }, "The card could not be moved.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The card could not be moved.");
    }
  }

  async function remove(card: WordCard) {
    if (!window.confirm(`Delete the card “${card.word}”? This can't be undone. (To take it off the shop for now, use Hide instead.)`)) return;
    setError("");
    try {
      await request(`/api/word-cards/${card.id}`, { method: "DELETE" }, "The card could not be deleted.");
      if (editingId === card.id) { setEditingId(""); setDraft(emptyWordCard); }
      setNotice(`Deleted “${card.word}”.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The card could not be deleted.");
    }
  }

  return (
    <section className="word-cards-admin" aria-label="Word cards">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Say it the Ethiopian way</p>
          <h2>Word cards</h2>
          <p>Cards on the shop that anyone can tap to put the words on their gift note. Add, edit, hide or reorder them here.</p>
        </div>
        <button type="button" className="button button-dark" onClick={startNew}>Add a card <span>+</span></button>
      </div>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="admin-products-layout">
        <div className="admin-product-list">
          {loading && <p className="word-card-empty">Loading cards…</p>}
          {!loading && cards.length === 0 && <p className="word-card-empty">No cards yet. The section is hidden on the shop until you add one.</p>}
          {cards.map((card, index) => (
            <article className={`admin-product-row word-card-row${card.active ? "" : " hidden-card"}`} key={card.id}>
              <span className={`word-card-swatch feeling-${card.colour}`} aria-hidden="true">{card.symbol}</span>
              <div className="admin-product-info">
                <span>{card.meaningEn || "—"}{card.active ? "" : " · Hidden"}</span>
                <h3 lang="am">{card.word}</h3>
                <p lang="am">“{card.note}”</p>
              </div>
              <div className="admin-row-actions">
                <button type="button" onClick={() => move(card, "up")} disabled={index === 0} aria-label={`Move ${card.word} up`}>↑</button>
                <button type="button" onClick={() => move(card, "down")} disabled={index === cards.length - 1} aria-label={`Move ${card.word} down`}>↓</button>
                <button type="button" onClick={() => edit(card)}>Edit</button>
                <button type="button" onClick={() => toggle(card)}>{card.active ? "Hide" : "Show"}</button>
                <button type="button" onClick={() => remove(card)}>Delete</button>
              </div>
            </article>
          ))}
        </div>

        <form className="product-editor" id="word-card-editor" onSubmit={save} noValidate>
          <p className="eyebrow">{editingId ? "Edit the card" : "Write a new card"}</p>
          <h2>{editingId ? "Update card" : "New card"}</h2>

          <div className="form-pair">
            <label className="field-label">Title word (shown big)
              <input value={draft.word} onChange={(event) => set("word", event.target.value)} maxLength={wordCardLimits.word} placeholder="ፍቅር" lang="am" required />
            </label>
            <label className="field-label">How it sounds <span>OPTIONAL</span>
              <input value={draft.sound} onChange={(event) => set("sound", event.target.value)} maxLength={wordCardLimits.sound} placeholder="fikir" />
            </label>
          </div>

          <label className="field-label">Words for the gift note
            <textarea value={draft.note} onChange={(event) => set("note", event.target.value)} maxLength={wordCardLimits.note} rows={3} placeholder="ለውዴ፣ ከሙሉ ፍቅሬ ጋር።" lang="am" required />
            <small className="word-card-count">{[...draft.note].length}/{wordCardLimits.note} · Customers can still change these words after picking the card.</small>
          </label>
          <label className="field-label">English meaning of those words <span>OPTIONAL · ENGLISH PAGE ONLY</span>
            <input value={draft.gloss} onChange={(event) => set("gloss", event.target.value)} maxLength={wordCardLimits.gloss} placeholder="To my dear one, with all my love." />
          </label>

          <div className="form-pair">
            <label className="field-label">Feeling (English) <span>OPTIONAL</span>
              <input value={draft.meaningEn} onChange={(event) => set("meaningEn", event.target.value)} maxLength={wordCardLimits.meaning} placeholder="Love" />
            </label>
            <label className="field-label">Feeling (Amharic) <span>OPTIONAL</span>
              <input value={draft.meaningAm} onChange={(event) => set("meaningAm", event.target.value)} maxLength={wordCardLimits.meaning} placeholder="ፍቅር" lang="am" />
            </label>
          </div>
          <div className="form-pair">
            <label className="field-label">Who it's for (English) <span>OPTIONAL</span>
              <input value={draft.occasionEn} onChange={(event) => set("occasionEn", event.target.value)} maxLength={wordCardLimits.occasion} placeholder="For a partner, a mother, a best friend" />
            </label>
            <label className="field-label">Who it's for (Amharic) <span>OPTIONAL</span>
              <input value={draft.occasionAm} onChange={(event) => set("occasionAm", event.target.value)} maxLength={wordCardLimits.occasion} placeholder="ለትዳር አጋር፣ ለእናት፣ ለቅርብ ጓደኛ" lang="am" />
            </label>
          </div>

          <div className="form-pair">
            <label className="field-label">Colour
              <select value={draft.colour} onChange={(event) => set("colour", event.target.value as WordCardColour)}>
                {wordCardColours.map((colour) => <option value={colour} key={colour}>{wordCardColourNames[colour]}</option>)}
              </select>
            </label>
            <fieldset className="field-label word-card-symbols">
              <legend>Symbol</legend>
              <div>
                {SYMBOLS.map((symbol) => (
                  <button type="button" key={symbol} className={draft.symbol === symbol ? "selected" : ""} aria-pressed={draft.symbol === symbol} onClick={() => set("symbol", symbol)}>{symbol}</button>
                ))}
                <input value={draft.symbol} onChange={(event) => set("symbol", event.target.value)} maxLength={wordCardLimits.symbol} aria-label="Or type a symbol or emoji" placeholder="🌼" />
              </div>
            </fieldset>
          </div>

          <label className="word-card-active">
            <input type="checkbox" checked={draft.active} onChange={(event) => set("active", event.target.checked)} /> Show on the shop
          </label>

          <p className="eyebrow word-card-preview-label">Preview</p>
          <div className={`feeling-card feeling-${draft.colour} word-card-preview`} aria-hidden="true">
            <span className="feeling-symbol">{draft.symbol}</span>
            <span className="feeling-word" lang="am">{draft.word || "ፍቅር"}</span>
            {(draft.sound || draft.meaningEn) && <span className="feeling-meaning"><i>{draft.sound}</i>{draft.sound && draft.meaningEn ? " · " : ""}{draft.meaningEn}</span>}
            {draft.occasionEn && <span className="feeling-occasion">{draft.occasionEn}</span>}
            <span className="feeling-note" lang="am">“{draft.note || "…"}”</span>
            {draft.gloss && <span className="feeling-gloss">{draft.gloss}</span>}
            <span className="feeling-cta">Use these words <span>→</span></span>
          </div>

          <button type="submit" className="button button-dark" disabled={saving}>
            {saving ? "Saving…" : editingId ? "Save changes" : "Add card"} <span>↗</span>
          </button>
          {editingId && <button type="button" className="text-button cancel-edit" onClick={startNew}>Cancel editing</button>}
        </form>
      </div>
    </section>
  );
}
