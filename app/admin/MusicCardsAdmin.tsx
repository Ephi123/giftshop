"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import PictureField from "../components/PictureField";
import SongPlayer, { SongPhoto } from "../components/SongPlayer";
import ClipChooser, { type Clip } from "./ClipChooser";
import LyricsSync from "./LyricsSync";
import MusicCategoriesAdmin from "./MusicCategoriesAdmin";
import {
  emptyMusicCard,
  isMusicCard,
  musicWholeAudioAccept,
  hasTimedLyrics,
  musicAudioUrl,
  musicCardLimits,
  type MusicCard,
  type MusicCardInput,
  type MusicCategory,
} from "../lib/musicCards";

// Admin → Music cards: songs customers can send with a gift, in categories the admin writes, with
// the musician's picture. Each song has its lyrics and the words that go on the gift note.

function clock(seconds: number) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function MusicCardsAdmin() {
  const [songs, setSongs] = useState<MusicCard[]>([]);
  const [categories, setCategories] = useState<MusicCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<MusicCardInput>(emptyMusicCard);
  const [editing, setEditing] = useState<MusicCard | null>(null);
  const [audio, setAudio] = useState<{ name: string; size: number; data: string; preview: string; trimmable: boolean } | null>(null);
  // Save the file as uploaded instead of a trimmed clip.
  const [keepWhole, setKeepWhole] = useState(false);
  // The "Sync lyrics" tool, for a saved song.
  const [syncing, setSyncing] = useState(false);
  // The part of the uploaded song to keep (at most half); the server cuts it.
  const [clip, setClip] = useState<Clip | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");

  const load = useCallback(async () => {
    try {
      const [songResponse, categoryResponse] = await Promise.all([
        fetch("/api/music-cards?admin=1", { cache: "no-store" }),
        fetch("/api/music-categories", { cache: "no-store" }),
      ]);
      if (!songResponse.ok) throw new Error(await readApiError(songResponse, "The songs could not be loaded."));
      const songResult: unknown = await songResponse.json();
      setSongs(Array.isArray(songResult) ? songResult.filter(isMusicCard) : []);
      if (!categoryResponse.ok) throw new Error(await readApiError(categoryResponse, "The categories could not be loaded."));
      setCategories(await categoryResponse.json() as MusicCategory[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The songs could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { if (audio?.preview) URL.revokeObjectURL(audio.preview); }, [audio]);

  const set = <K extends keyof MusicCardInput>(key: K, value: MusicCardInput[K]) => setDraft((card) => ({ ...card, [key]: value }));

  /** The same musician's picture from another song, so it is uploaded only once. */
  function reusePhoto() {
    const artist = draft.artist.trim().toLowerCase();
    const known = artist && !draft.artistPhoto && songs.find((song) => song.artistPhoto && song.artist.trim().toLowerCase() === artist);
    if (known) set("artistPhoto", known.artistPhoto);
  }

  function scrollToEditor() {
    document.getElementById("music-card-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function startNew() {
    setSyncing(false);
    setEditing(null);
    setDraft(emptyMusicCard);
    setAudio(null);
    setKeepWhole(false);
    setError("");
    setNotice("");
    scrollToEditor();
  }

  function edit(song: MusicCard) {
    setSyncing(false);
    setEditing(song);
    setDraft({ title: song.title, artist: song.artist, artistPhoto: song.artistPhoto, categoryId: song.categoryId, lyrics: song.lyrics, note: song.note, active: song.active });
    setAudio(null);
    setKeepWhole(false);
    setError("");
    setNotice("");
    scrollToEditor();
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setError("");
    if (!file) return;
    // Some computers don't name the type of an audio file; go by its extension then.
    const byName: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", webm: "audio/webm", flac: "audio/flac" };
    const extension = file.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || "";
    const kind = byName[extension] || (file.type.startsWith("audio/") ? file.type : "");
    if (!kind) return setError("Choose an audio file: MP3, M4A, AAC, OGG, WEBM, FLAC or WAV.");
    // Only MP3 and WAV can be trimmed here; other formats can only be kept whole.
    const trimmable = kind === "audio/mpeg" || kind === "audio/wav";
    if (file.size > musicCardLimits.audioBytes) return setError("Choose a song file smaller than 25 MB.");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return setError("That file couldn't be read. Try another one.");
      const data = reader.result.replace(/^data:[^;,]*/, `data:${kind}`);
      setAudio({ name: file.name, size: file.size, data, preview: URL.createObjectURL(file), trimmable });
      if (!draft.title.trim()) set("title", file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim().slice(0, musicCardLimits.title));
    };
    reader.onerror = () => setError("That file couldn't be read. Try another one.");
    reader.readAsDataURL(file);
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
    if (!draft.title.trim()) return setError("Give the song a title.");
    if (!editing && !audio) return setError("Add the song file.");
    if (audio && !audio.trimmable && !keepWhole) {
      return setError("Only MP3 and WAV songs can be trimmed. Convert the song to MP3, or tick “Keep the whole song”.");
    }
    setSaving(true);
    try {
      await request(editing ? `/api/music-cards/${editing.id}` : "/api/music-cards", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify({
          ...draft,
          ...(audio ? {
            audioData: audio.data,
            audioName: audio.name,
            ...(keepWhole ? { keepWhole: true } : clip ? { trimStart: clip.start, trimEnd: clip.end } : {}),
          } : {}),
        }),
      }, "The song could not be saved.");
      setNotice(editing ? `Saved “${draft.title}”.` : `Added “${draft.title}”.${draft.active ? " It's now on the shop." : ""}`);
      setEditing(null);
      setDraft(emptyMusicCard);
      setAudio(null);
      setKeepWhole(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The song could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(song: MusicCard) {
    setError("");
    try {
      await request(`/api/music-cards/${song.id}`, {
        method: "PATCH",
        body: JSON.stringify({ title: song.title, artist: song.artist, artistPhoto: song.artistPhoto, categoryId: song.categoryId, lyrics: song.lyrics, note: song.note, active: !song.active }),
      }, "The song could not be changed.");
      setNotice(song.active ? `“${song.title}” is hidden from the shop. Gifts already sent with it still play it.` : `“${song.title}” is on the shop again.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The song could not be changed.");
    }
  }

  async function move(song: MusicCard, direction: "up" | "down") {
    setError("");
    try {
      await request(`/api/music-cards/${song.id}`, { method: "PATCH", body: JSON.stringify({ move: direction }) }, "The song could not be moved.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The song could not be moved.");
    }
  }

  async function remove(song: MusicCard) {
    if (!window.confirm(`Delete “${song.title}” and its file? This can't be undone. (To take it off the shop for now, use Hide instead.)`)) return;
    setError("");
    try {
      await request(`/api/music-cards/${song.id}`, { method: "DELETE" }, "The song could not be deleted.");
      if (editing?.id === song.id) { setEditing(null); setDraft(emptyMusicCard); setAudio(null); }
      setNotice(`Deleted “${song.title}”.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The song could not be deleted.");
    }
  }

  const shown = filter === "all" ? songs : songs.filter((song) => (song.categoryId || "none") === filter);
  const usedCategories = categories.filter((card) => songs.some((song) => song.categoryId === card.id));

  return (
    <section className="word-cards-admin music-cards-admin" aria-label="Music cards">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Songs for the gift message</p>
          <h2>Music cards</h2>
          <p>Songs customers can play on the shop and send with their gift, with the lyrics and the words for the gift note. Customers choose them by the categories you write below.</p>
        </div>
        <button type="button" className="button button-dark" onClick={startNew}>Add a song <span>+</span></button>
      </div>

      <p className="music-rights-note">Only the first half of each song is kept. Even so, only add songs you have the right to share, such as songs licensed from the artist or their label, or your own recordings. The same goes for the lyrics.</p>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <MusicCategoriesAdmin
        categories={categories}
        counts={new Map(categories.map((category) => [category.id, songs.filter((song) => song.categoryId === category.id).length]))}
        onChanged={load}
      />

      <div className="admin-products-layout">
        <div className="admin-product-list">
          {songs.length > 0 && (
            <div className="admin-filter-row" role="group" aria-label="Show songs in">
              <button type="button" className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All ({songs.length})</button>
              {usedCategories.map((card) => (
                <button type="button" key={card.id} className={filter === card.id ? "active" : ""} onClick={() => setFilter(card.id)}>
                  {card.name} ({songs.filter((song) => song.categoryId === card.id).length})
                </button>
              ))}
              {songs.some((song) => !song.categoryId) && (
                <button type="button" className={filter === "none" ? "active" : ""} onClick={() => setFilter("none")}>No category</button>
              )}
            </div>
          )}
          {loading && <p className="word-card-empty">Loading songs…</p>}
          {!loading && songs.length === 0 && <p className="word-card-empty">No songs yet. The music section is hidden on the shop until you add one.</p>}
          {shown.map((song, index) => (
            <article className={`admin-product-row word-card-row music-card-row${song.active ? "" : " hidden-card"}`} key={song.id}>
              <SongPhoto song={song} />
              <div className="admin-product-info">
                <span>
                  {song.category ? song.category.name : "No category"}
                  {song.giftCount ? ` · Sent ${song.giftCount}×` : ""}{song.active ? "" : " · Hidden"}
                </span>
                <h3>{song.title}</h3>
                <p>
                  {song.artist || "Unknown artist"}
                  {song.clipStart === null
                    ? ` · Whole song${song.audioSeconds ? ` · ${clock(song.audioSeconds)}` : ""}`
                    : song.audioSeconds ? ` · Clip ${clock(song.clipStart)}–${clock(song.clipStart + song.audioSeconds)}${song.originalSeconds ? ` of ${clock(song.originalSeconds)}` : ""}` : ""}
                  {` · ${formatSize(song.audioSize)}`}{song.lyrics ? (hasTimedLyrics(song.lyrics) ? " · Synced lyrics" : " · Lyrics (not synced)") : " · No lyrics"}
                </p>
                <SongPlayer src={musicAudioUrl(song)} title={song.title} playLabel="Play" pauseLabel="Pause" className="song-player-compact" />
              </div>
              <div className="admin-row-actions">
                {filter === "all" && <>
                  <button type="button" onClick={() => move(song, "up")} disabled={index === 0} aria-label={`Move ${song.title} up`}>↑</button>
                  <button type="button" onClick={() => move(song, "down")} disabled={index === shown.length - 1} aria-label={`Move ${song.title} down`}>↓</button>
                </>}
                <button type="button" onClick={() => edit(song)}>Edit</button>
                <button type="button" onClick={() => toggle(song)}>{song.active ? "Hide" : "Show"}</button>
                <button type="button" onClick={() => remove(song)} disabled={Boolean(song.giftCount)} title={song.giftCount ? "Sent with gifts: hide it instead" : undefined}>Delete</button>
              </div>
            </article>
          ))}
        </div>

        <form className="product-editor" id="music-card-editor" onSubmit={save} noValidate>
          <p className="eyebrow">{editing ? "Edit the song" : "Add a new song"}</p>
          <h2>{editing ? "Update song" : "New song"}</h2>

          <label className="upload-field music-upload">
            <input type="file" accept={musicWholeAudioAccept} onChange={chooseFile} />
            <span className="upload-icon">♪</span>
            <span>
              <b>{audio ? audio.name : editing ? `Current file: ${editing.audioName}` : "Choose the song file"}</b>
              <small>{audio ? formatSize(audio.size) : editing ? "Choose a file only to replace it" : "MP3 or WAV to trim; any audio file to keep whole · up to 25 MB"}</small>
            </span>
            <span className="upload-action">{audio || editing ? "Change" : "Browse"}</span>
          </label>
          {audio && (
            <label className="word-card-active music-keep-whole">
              <input type="checkbox" checked={keepWhole} onChange={(event) => setKeepWhole(event.target.checked)} />
              <span>
                <b>Keep the whole song (no trimming)</b>
                <small>{audio.trimmable
                  ? "Only for songs you own or have a licence to share in full."
                  : "This format can't be trimmed here: tick this to keep it whole, or convert it to MP3 to trim it. Only for songs you own or have a licence to share in full."}</small>
              </span>
            </label>
          )}
          {audio && audio.trimmable && !keepWhole && <ClipChooser key={audio.preview} src={audio.preview} onChange={setClip} />}
          {audio && (keepWhole || !audio.trimmable) && <audio className="music-upload-preview" src={audio.preview} controls preload="metadata" />}
          {!(audio && (keepWhole || !audio.trimmable)) && <p className="music-trim-note">✂ Only the part you choose is kept, at most <b>half</b> of the song; the rest is never saved or played. An MP3 keeps its original sound quality; a WAV gets a short fade-in and fade-out.{editing && !audio && editing.audioSeconds ? ` To keep a different part, choose the full song file again.` : ""}</p>}

          <div className="form-pair">
            <label className="field-label">Song title
              <input value={draft.title} onChange={(event) => set("title", event.target.value)} maxLength={musicCardLimits.title} placeholder="Song title" required />
            </label>
            <label className="field-label">Artist <span>OPTIONAL</span>
              <input value={draft.artist} onChange={(event) => set("artist", event.target.value)} onBlur={reusePhoto} maxLength={musicCardLimits.artist} placeholder="Artist name" />
            </label>
          </div>

          <div className="field-label">The musician&apos;s picture <span>OPTIONAL</span></div>
          <PictureField value={draft.artistPhoto} label="Add a picture" onChange={(picture) => set("artistPhoto", picture)} onError={setError} />
          <small className="word-card-count">Customers see it on the music card. Use a picture you have the right to show.</small>

          <label className="field-label">Category
            <select value={draft.categoryId || ""} onChange={(event) => set("categoryId", event.target.value || null)}>
              <option value="">No category</option>
              {categories.map((card) => (
                <option value={card.id} key={card.id}>{card.name}{card.nameAm ? ` · ${card.nameAm}` : ""}</option>
              ))}
            </select>
            <small className="word-card-count">Write more in “Music categories” above.</small>
          </label>

          <label className="field-label">Words for the gift note <span>OPTIONAL</span>
            <textarea value={draft.note} onChange={(event) => set("note", event.target.value)} maxLength={musicCardLimits.note} rows={3} lang="am" placeholder="ይህ ዘፈን ላንተ/ላንቺ ነው።" />
            <small className="word-card-count">
              {[...draft.note].length}/{musicCardLimits.note} · Put on the gift note when a customer picks this song; they can change them.
            </small>
          </label>

          <label className="field-label">Lyrics <span>OPTIONAL</span>
            <textarea className="music-lyrics-input" value={draft.lyrics} onChange={(event) => set("lyrics", event.target.value)} maxLength={musicCardLimits.lyrics} rows={10} lang="am" placeholder={"First line of the song\nSecond line…\n\nChorus…"} />
            <small className="word-card-count">{[...draft.lyrics].length}/{musicCardLimits.lyrics} · One line per sung line. The recipient sees them follow the song{hasTimedLyrics(draft.lyrics) ? " (synced ✓)" : "; sync them for exact timing, or they're spread evenly"}.</small>
          </label>
          {draft.lyrics.trim() && !syncing && (
            editing && !audio ? (
              <button type="button" className="button button-outline lyrics-sync-open" onClick={() => setSyncing(true)}>
                🎤 {hasTimedLyrics(draft.lyrics) ? "Sync the lyrics again" : "Sync the lyrics with the song"}
              </button>
            ) : (
              <small className="word-card-count">{audio && editing ? "Save the new file first, then sync the lyrics." : "After adding the song, use Edit → “Sync the lyrics with the song” for exact timing."}</small>
            )
          )}
          {syncing && editing && (
            <LyricsSync
              src={musicAudioUrl(editing)}
              lyrics={draft.lyrics}
              onDone={(lyrics) => { set("lyrics", lyrics); setSyncing(false); setNotice("Timings added to the lyrics. Press “Save changes” to keep them."); }}
              onCancel={() => setSyncing(false)}
            />
          )}

          <label className="word-card-active">
            <input type="checkbox" checked={draft.active} onChange={(event) => set("active", event.target.checked)} /> Show on the shop
          </label>

          <button type="submit" className="button button-dark" disabled={saving}>
            {saving ? (audio && !keepWhole ? "Trimming and saving…" : "Saving…") : editing ? "Save changes" : "Add song"} <span>↗</span>
          </button>
          {editing && <button type="button" className="text-button cancel-edit" onClick={startNew}>Cancel editing</button>}
        </form>
      </div>
    </section>
  );
}
