"use client";

import { type CSSProperties, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

// A small play/pause player for a music card's song. Starting one song pauses any
// other song player on the page.

export type SongPlayerHandle = { play: () => void; seek: (seconds: number) => void };

type Props = {
  src: string;
  title: string;
  playLabel: string;
  pauseLabel: string;
  /** "none" on the shop so songs download only when played. */
  preload?: "none" | "metadata";
  onEnded?: () => void;
  /** Called as the song plays (for lyrics that follow along). */
  onTime?: (seconds: number, duration: number) => void;
  className?: string;
};

const PLAY_EVENT = "mesbo-song-play";
// Songs are clips, so fade the last seconds out rather than stopping mid-note.
// (iPhones ignore volume changes from a page; there it simply ends.)
const FADE_SECONDS = 2.5;

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const SongPlayer = forwardRef<SongPlayerHandle, Props>(function SongPlayer(
  { src, title, playLabel, pauseLabel, preload = "none", onEnded, onTime, className },
  ref,
) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);

  useImperativeHandle(ref, () => ({
    play: () => void audio.current?.play().catch(() => undefined),
    seek: (seconds: number) => {
      const element = audio.current;
      if (!element) return;
      element.currentTime = Math.max(0, seconds);
      if (element.paused) void element.play().catch(() => undefined);
    },
  }), []);

  // Pause when another song starts.
  useEffect(() => {
    const other = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== src) audio.current?.pause();
    };
    window.addEventListener(PLAY_EVENT, other);
    return () => window.removeEventListener(PLAY_EVENT, other);
  }, [src]);

  function toggle() {
    const element = audio.current;
    if (!element) return;
    setFailed(false);
    if (element.paused) void element.play().catch(() => setFailed(true));
    else element.pause();
  }

  return (
    <div className={`song-player${playing ? " playing" : ""}${className ? ` ${className}` : ""}`}>
      <button
        type="button"
        className="song-play-button"
        onClick={toggle}
        aria-label={`${playing ? pauseLabel : playLabel}: ${title}`}
      >
        <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
      </button>
      <input
        className="song-seek"
        type="range"
        min={0}
        max={duration || 0}
        step={0.1}
        value={Math.min(time, duration || 0)}
        onChange={(event) => { if (audio.current) audio.current.currentTime = Number(event.target.value); }}
        aria-label={title}
        disabled={!duration}
        style={{ "--song-progress": `${duration ? (time / duration) * 100 : 0}%` } as CSSProperties}
      />
      <span className="song-time">{failed ? "!" : `${clock(time)}${duration ? ` / ${clock(duration)}` : ""}`}</span>
      <audio
        ref={audio}
        src={src}
        preload={preload}
        onPlay={() => { setPlaying(true); window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: src })); }}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); onEnded?.(); }}
        onTimeUpdate={(event) => {
          const element = event.currentTarget;
          setTime(element.currentTime);
          onTime?.(element.currentTime, element.duration);
          const left = element.duration - element.currentTime;
          element.volume = Number.isFinite(left) && left < FADE_SECONDS ? Math.max(0, left / FADE_SECONDS) : 1;
        }}
        onLoadedMetadata={(event) => { setDuration(event.currentTarget.duration); onTime?.(0, event.currentTarget.duration); }}
        onDurationChange={(event) => setDuration(event.currentTarget.duration)}
        onError={() => { setPlaying(false); setFailed(true); }}
      />
    </div>
  );
});

export default SongPlayer;

/** The musician's picture, or a note when the song has none. */
export function SongPhoto({ song, className = "song-photo" }: { song: { artist: string; artistPhoto?: string }; className?: string }) {
  return (
    <span className={className}>
      {song.artistPhoto ? <img src={song.artistPhoto} alt={song.artist} loading="lazy" /> : <span aria-hidden="true">♪</span>}
    </span>
  );
}
