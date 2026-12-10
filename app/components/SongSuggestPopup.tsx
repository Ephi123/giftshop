"use client";

import { useEffect, useState } from "react";
import { fetchSongSuggestions, matchSuggestions, SuggestionCards, useSongAi, type SuggestionResult, type Translate } from "./SongSuggestions";
import type { MusicCard } from "../lib/musicCards";

// The pop-up that opens as soon as the customer finishes their gift note:
// "🎶 Songs for {name} that fit your note". It asks for suggestions straight away
// (Google Gemini when set up, otherwise the built-in matcher), then offers them with
// a player and the reason, plus "See all songs" and "No, thanks".

type Props = {
  note: string;
  recipientName: string;
  songs: MusicCard[];
  selectedId?: string;
  lang: string;
  t: Translate;
  onChoose: (song: MusicCard) => void;
  onBrowse: () => void;
  onClose: () => void;
};

export default function SongSuggestPopup({ note, recipientName, songs, selectedId, lang, t, onChoose, onBrowse, onClose }: Props) {
  const usesAi = useSongAi();
  const [result, setResult] = useState<SuggestionResult | null>(null);
  const [error, setError] = useState("");
  const name = recipientName.trim().split(/\s+/)[0] || "";

  useEffect(() => {
    let cancelled = false;
    fetchSongSuggestions(note, name)
      .then((value) => { if (!cancelled) setResult(value); })
      .catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? t(cause.message) : t("Song suggestions aren't available right now.")); });
    return () => { cancelled = true; };
    // Asked once per opening; the note shown is the one it was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [onClose]);

  const found = matchSuggestions(result, songs);
  const loading = !result && !error;

  return (
    <div className="song-chooser-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="song-chooser modal-card song-suggest-popup" role="dialog" aria-modal="true" aria-labelledby="song-suggest-title" aria-busy={loading}>
        <button type="button" className="close-button modal-close" onClick={onClose} aria-label={t("Close")}>×</button>
        <div className="song-chooser-head">
          <p className="eyebrow"><span aria-hidden="true">🎶</span> {name ? t("A song for {name}", { name }) : t("Send a song")}</p>
          <h2 id="song-suggest-title">{name ? t("Send {name} a song that fits your note?", { name }) : t("Send a song that fits your note?")}</h2>
        </div>
        <blockquote className="song-suggest-note">“{note.trim()}”</blockquote>
        <div aria-live="polite">
          {loading && (
            <p className="song-suggest-loading">
              <span className="spinner spinner-dark" aria-hidden="true" /> {usesAi ? t("✨ AI is reading your note to find songs…") : t("Finding songs for your note…")}
            </p>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          {result && (found.length ? (
            <div className="song-suggestion-list">
              <p className="song-suggestion-source">{result.source === "ai" ? t("✨ Suggested by AI for your note") : t("Suggested for your note")}</p>
              <SuggestionCards items={found} selectedId={selectedId} lang={lang} t={t} onChoose={onChoose} />
            </div>
          ) : (
            <p className="song-suggestion-none">{t("We couldn't find a song that fits this note. Browse all the songs instead.")}</p>
          ))}
        </div>
        <div className="song-suggest-actions">
          <button type="button" className="button button-outline" onClick={onBrowse}>{t("See all songs")} <span aria-hidden="true">🎵</span></button>
          <button type="button" className="text-button" onClick={onClose}>{t("No, thanks")}</button>
        </div>
        {usesAi && <p className="privacy-note">{t("Uses Google Gemini AI: your note is sent to Google to find songs.")}</p>}
      </section>
    </div>
  );
}
