"use client";

import { useEffect, useRef, useState } from "react";

// Lets an admin choose which part of an uploaded song to keep: at most half of it
// (the server enforces the same limit). Starts on the first half.

export type Clip = { start: number; end: number };

const MAX_SHARE = 0.5;
const MIN_SECONDS = 5;

function clock(seconds: number) {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export default function ClipChooser({ src, onChange }: { src: string; onChange: (clip: Clip | null) => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(0);
  const [clip, setClip] = useState<Clip>({ start: 0, end: 0 });
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const longest = duration * MAX_SHARE;

  useEffect(() => { onChange(duration ? clip : null); }, [clip, duration, onChange]);

  function loaded(seconds: number) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    setDuration(seconds);
    setClip({ start: 0, end: seconds * MAX_SHARE });
  }

  function update(next: Clip) {
    let start = Math.min(Math.max(0, next.start), Math.max(0, duration - MIN_SECONDS));
    let end = Math.min(duration, Math.max(next.end, start + MIN_SECONDS));
    // Too long: keep the edge being moved and pull the other one in.
    if (end - start > longest) {
      if (next.start !== clip.start) end = start + longest;
      else start = end - longest;
    }
    start = Math.max(0, start);
    setClip({ start, end });
  }

  function preset(which: "first" | "middle" | "last") {
    if (which === "first") update({ start: 0, end: longest });
    if (which === "middle") update({ start: (duration - longest) / 2, end: (duration + longest) / 2 });
    if (which === "last") update({ start: duration - longest, end: duration });
  }

  function playClip() {
    const element = audio.current;
    if (!element) return;
    if (playing) { element.pause(); return; }
    element.currentTime = clip.start;
    void element.play().catch(() => undefined);
  }

  const played = duration ? (now / duration) * 100 : 0;

  return (
    <div className="clip-chooser">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onLoadedMetadata={(event) => loaded(event.currentTarget.duration)}
        onDurationChange={(event) => { if (!duration) loaded(event.currentTarget.duration); }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => {
          const time = event.currentTarget.currentTime;
          setNow(time);
          if (time >= clip.end) event.currentTarget.pause();
        }}
      />
      {!duration ? (
        <p className="clip-loading">Reading the song…</p>
      ) : (
        <>
          <div className="clip-heading">
            <b>✂ Choose the part to keep</b>
            <span>{clock(clip.start)} – {clock(clip.end)} · keeps {clock(clip.end - clip.start)} of {clock(duration)} (at most half)</span>
          </div>
          <div className="clip-track" aria-hidden="true">
            <span className="clip-selected" style={{ left: `${(clip.start / duration) * 100}%`, width: `${((clip.end - clip.start) / duration) * 100}%` }} />
            {playing && <span className="clip-playhead" style={{ left: `${played}%` }} />}
          </div>
          <div className="form-pair clip-sliders">
            <label className="field-label">Start · {clock(clip.start)}
              <input type="range" min={0} max={duration} step={0.5} value={clip.start} onChange={(event) => update({ ...clip, start: Number(event.target.value) })} />
            </label>
            <label className="field-label">End · {clock(clip.end)}
              <input type="range" min={0} max={duration} step={0.5} value={clip.end} onChange={(event) => update({ ...clip, end: Number(event.target.value) })} />
            </label>
          </div>
          <div className="clip-actions">
            <button type="button" onClick={() => preset("first")}>First half</button>
            <button type="button" onClick={() => preset("middle")}>Middle</button>
            <button type="button" onClick={() => preset("last")}>Second half</button>
            <button type="button" className="clip-play" onClick={playClip}>{playing ? "❚❚ Stop" : "▶ Play this part"}</button>
          </div>
        </>
      )}
    </div>
  );
}
