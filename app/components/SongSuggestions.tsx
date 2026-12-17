"use client";

import { useEffect, useState } from "react";
import SongPlayer, { SongPhoto } from "./SongPlayer";
import { readApiError } from "./form";
import { categoryName, musicAudioUrl, type MusicCard } from "../lib/musicCards";

// Song suggestions for a gift note. The pop-up (SongSuggestPopup) asks as soon as the
// customer finishes the note; this panel under the note lets them ask again after
// changing it. With Google Gemini set up, both say the note is sent to Google.

export type Translate = (key: string, values?: Record<string, string | number>) => string;
export type Suggestion = { id: string; reasonEn: string; reasonAm: string };
export type SuggestionResult = { note: string; source: "ai" | "basic"; suggestions: Suggestion[] };

/** A note worth suggesting songs for: two words, or Amharic text. */
export function noteReadyForSongs(note: string): boolean {
  const text = note.trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  return [...text].length >= 3 && (words >= 2 || /\p{Script=Ethiopic}{2,}/u.test(text));
}

export async function fetchSongSuggestions(note: string, recipient: string): Promise<SuggestionResult> {
  const response = await fetch("/api/music-cards/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note: note.trim(), recipient }),
  });
  if (!response.ok) throw new Error(await readApiError(response, "Song suggestions aren't available right now."));
  const value = await response.json() as { source: "ai" | "basic"; suggestions: Suggestion[] };
  return { note: note.trim(), source: value.source, suggestions: Array.isArray(value.suggestions) ? value.suggestions : [] };
}

/** Whether suggestions use Google Gemini, so the page can say the note goes to Google. */
export function useSongAi(): boolean {
  const [usesAi, setUsesAi] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/music-cards/recommend", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: unknown) => { if (!cancelled) setUsesAi(Boolean(value && typeof value === "object" && "ai" in value && value.ai)); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  return usesAi;
}

export function matchSuggestions(result: SuggestionResult | null, songs: MusicCard[]) {
  return (result?.suggestions || [])
    .map((suggestion) => ({ suggestion, song: songs.find((song) => song.id === suggestion.id) }))
    .filter((item): item is { suggestion: Suggestion; song: MusicCard } => Boolean(item.song));
}

type CardsProps = {
  items: { suggestion: Suggestion; song: MusicCard }[];
  selectedId?: string;
  lang: string;
  t: Translate;
  onChoose: (song: MusicCard) => void;
};

export function SuggestionCards({ items, selectedId, lang, t, onChoose }: CardsProps) {
  return (
    <>
      {items.map(({ suggestion, song }) => {
        const reason = lang === "am" ? suggestion.reasonAm || suggestion.reasonEn : suggestion.reasonEn || suggestion.reasonAm;
        return (
          <div key={song.id} className={`song-suggestion${song.id === selectedId ? " chosen" : ""}`}>
            <div className="song-option-head">
              <SongPhoto song={song} />
              <div>
                <b>{song.title}</b>
                <small>{[song.artist, song.category ? categoryName(song.category, lang) : ""].filter(Boolean).join(" · ")}</small>
              </div>
              <button type="button" className="button button-dark song-option-choose" onClick={() => onChoose(song)}>
                {song.id === selectedId ? t("Chosen ✓") : t("Choose")}
              </button>
            </div>
            {reason && <p className="song-suggestion-reason" lang={lang === "am" && suggestion.reasonAm ? "am" : "en"}>{reason}</p>}
            <SongPlayer src={musicAudioUrl(song)} title={song.title} playLabel={t("Play")} pauseLabel={t("Pause")} className="song-player-compact" />
          </div>
        );
      })}
    </>
  );
}

type Props = {
  note: string;
  recipient: string;
  songs: MusicCard[];
  selectedId?: string;
  lang: string;
  t: Translate;
  onChoose: (song: MusicCard) => void;
};

export default function SongSuggestions({ note, recipient, songs, selectedId, lang, t, onChoose }: Props) {
  const usesAi = useSongAi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SuggestionResult | null>(null);

  const ready = noteReadyForSongs(note);
  const stale = result !== null && result.note !== note.trim();

  async function suggest() {
    setBusy(true);
    setError("");
    try {
      setResult(await fetchSongSuggestions(note, recipient));
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("Song suggestions aren't available right now."));
    } finally {
      setBusy(false);
    }
  }

  if (!songs.length) return null;
  const found = matchSuggestions(result, songs);

  return (
    <div className="song-suggestions" aria-live="polite">
      <button type="button" className="song-suggest-button" onClick={() => void suggest()} disabled={!ready || busy}>
        {busy ? <span className="spinner spinner-dark" aria-hidden="true" /> : <span aria-hidden="true">✨</span>}
        <span>
          <b>{busy ? t("Finding songs for your note…") : result && !stale ? t("Suggest again") : t("Suggest songs for my note")}</b>
          <small>
            {!ready
              ? t("Write your note first, then we'll find songs that fit it.")
              : usesAi
                ? t("Uses Google Gemini AI: your note is sent to Google to find songs.")
                : t("We match the feeling of your note to our songs.")}
          </small>
        </span>
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {result && !busy && (
        found.length ? (
          <div className={`song-suggestion-list${stale ? " stale" : ""}`}>
            <p className="song-suggestion-source">
              {result.source === "ai" ? t("✨ Suggested by AI for your note") : t("Suggested for your note")}
              {stale && <> · {t("Your note changed: suggest again for new songs.")}</>}
            </p>
            <SuggestionCards items={found} selectedId={selectedId} lang={lang} t={t} onChoose={onChoose} />
          </div>
        ) : (
          <p className="song-suggestion-none">{t("We couldn't find a song that fits this note. Browse all the songs instead.")}</p>
        )
      )}
    </div>
  );
}
