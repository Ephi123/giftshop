"use client";

import { useEffect, useState } from "react";
import SongPlayer from "./SongPlayer";
import { musicAudioUrl, plainLyrics, type MusicCard, type MusicCategory } from "../lib/musicCards";

// The pop-up at checkout: first "Do you want to send a song to {name}?", then the
// songs by category, each with a player and its lyrics, to pick one.

type Translate = (key: string, values?: Record<string, string | number>) => string;

type Props = {
  songs: MusicCard[];
  categories: MusicCategory[];
  recipientName: string;
  /** "ask" opens on the question; "pick" goes straight to the songs. */
  stage: "ask" | "pick";
  selectedId?: string;
  lang: string;
  t: Translate;
  onChoose: (song: MusicCard) => void;
  onSkip: () => void;
};

export default function SongChooser({ songs, categories, recipientName, stage: startStage, selectedId, lang, t, onChoose, onSkip }: Props) {
  const [stage, setStage] = useState(startStage);
  const [category, setCategory] = useState("all");
  const [openLyrics, setOpenLyrics] = useState("");
  const name = recipientName.trim().split(/\s+/)[0] || "";

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onSkip(); } };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [onSkip]);

  const shown = category === "all" ? songs : songs.filter((song) => (song.category?.id || "other") === category);

  return (
    <div className="song-chooser-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onSkip(); }}>
      <section className={`song-chooser modal-card song-chooser-${stage}`} role="dialog" aria-modal="true" aria-labelledby="song-chooser-title">
        <button type="button" className="close-button modal-close" onClick={onSkip} aria-label={t("Close")}>×</button>
        {stage === "ask" ? (
          <div className="song-ask">
            <span className="song-ask-notes" aria-hidden="true">🎶</span>
            <h2 id="song-chooser-title">
              {name ? t("Do you want to send a song to {name}?", { name }) : t("Do you want to send a song with your gift?")}
            </h2>
            <p>{t("Pick a song they'll hear when they open your gift, with its lyrics to sing along.")}</p>
            <div className="song-ask-actions">
              <button type="button" className="button button-dark" onClick={() => setStage("pick")} autoFocus>
                {t("Yes, choose a song")} <span aria-hidden="true">🎵</span>
              </button>
              <button type="button" className="button button-outline" onClick={onSkip}>{t("No, thanks")}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="song-chooser-head">
              <p className="eyebrow"><span aria-hidden="true">🎶</span> {name ? t("A song for {name}", { name }) : t("Send a song")}</p>
              <h2 id="song-chooser-title">{t("Choose a song")}</h2>
            </div>
            {categories.length > 0 && (
              <div className="music-categories song-chooser-categories" role="group" aria-label={t("Song categories")}>
                <button type="button" className={`category-chip${category === "all" ? " active" : ""}`} aria-pressed={category === "all"} onClick={() => setCategory("all")}>{t("All songs")}</button>
                {categories.map((item) => (
                  <button type="button" key={item.id} className={`category-chip${category === item.id ? " active" : ""}`} aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
                    {item.symbol && <span aria-hidden="true">{item.symbol} </span>}<span lang="am">የ{item.word}</span>
                    {lang !== "am" && item.meaningEn && <small> · {item.meaningEn}</small>}
                  </button>
                ))}
                {songs.some((song) => !song.category) && (
                  <button type="button" className={`category-chip${category === "other" ? " active" : ""}`} aria-pressed={category === "other"} onClick={() => setCategory("other")}>{t("Other songs")}</button>
                )}
              </div>
            )}
            <ul className="song-chooser-list">
              {shown.map((song) => {
                const lyrics = plainLyrics(song.lyrics);
                return (
                  <li key={song.id} className={`song-option feeling-${song.category?.colour || "green"}${song.id === selectedId ? " chosen" : ""}`}>
                    <div className="song-option-head">
                      <div>
                        <b>{song.title}</b>
                        <small>{[song.artist, song.category ? `${song.category.symbol} የ${song.category.word}` : ""].filter(Boolean).join(" · ")}</small>
                      </div>
                      <button type="button" className="button button-dark song-option-choose" onClick={() => onChoose(song)}>
                        {song.id === selectedId ? t("Chosen ✓") : t("Choose")}
                      </button>
                    </div>
                    <SongPlayer src={musicAudioUrl(song)} title={song.title} playLabel={t("Play")} pauseLabel={t("Pause")} />
                    {lyrics && (
                      <>
                        <button type="button" className="text-button song-option-lyrics-toggle" aria-expanded={openLyrics === song.id} onClick={() => setOpenLyrics(openLyrics === song.id ? "" : song.id)}>
                          {openLyrics === song.id ? t("Hide lyrics") : t("Lyrics")}
                        </button>
                        {openLyrics === song.id && <p className="song-option-lyrics" lang="am">{lyrics}</p>}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="song-chooser-foot">
              <button type="button" className="text-button" onClick={onSkip}>{t("Continue without a song")}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
