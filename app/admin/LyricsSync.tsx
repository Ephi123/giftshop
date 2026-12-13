"use client";

import { useMemo, useRef, useState } from "react";
import { lyricStamp, parseLyrics, plainLyrics } from "../lib/musicCards";

// Admin → Music cards → Sync lyrics: play the saved song and tap as each line
// starts. The times are written into the lyrics ("[0:12.40] a line"), so the
// recipient's page can highlight each line as it's sung.

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export default function LyricsSync({ src, lyrics, onDone, onCancel }: {
  src: string;
  lyrics: string;
  onDone: (lyrics: string) => void;
  onCancel: () => void;
}) {
  const lines = useMemo(() => parseLyrics(lyrics), [lyrics]);
  const sung = useMemo(() => lines.map((line, index) => (line.text ? index : -1)).filter((index) => index >= 0), [lines]);
  const [times, setTimes] = useState<(number | null)[]>(() => lines.map((line) => line.time));
  const [next, setNext] = useState(0);
  const [started, setStarted] = useState(false);
  const [now, setNow] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const tapButton = useRef<HTMLButtonElement>(null);
  const done = next >= sung.length;

  function start() {
    const element = audio.current;
    if (!element) return;
    setTimes(lines.map(() => null));
    setNext(0);
    setStarted(true);
    element.currentTime = 0;
    void element.play().catch(() => undefined);
    tapButton.current?.focus();
  }

  function tap() {
    const element = audio.current;
    if (!element || done) return;
    const index = sung[next];
    setTimes((current) => current.map((time, at) => (at === index ? element.currentTime : time)));
    setNext(next + 1);
    if (next + 1 >= sung.length) element.pause();
  }

  function undo() {
    if (next === 0) return;
    const index = sung[next - 1];
    const element = audio.current;
    if (element && times[index] !== null) element.currentTime = Math.max(0, (times[index] as number) - 2);
    setTimes((current) => current.map((time, at) => (at === index ? null : time)));
    setNext(next - 1);
  }

  function save() {
    onDone(lines.map((line, index) => (line.text && times[index] !== null ? `${lyricStamp(times[index] as number)} ${line.text}` : line.text)).join("\n"));
  }

  const allTimed = sung.length > 0 && sung.every((index) => times[index] !== null);

  return (
    <div className="lyrics-sync" role="group" aria-label="Sync lyrics">
      <div className="lyrics-sync-head">
        <b>🎤 Sync the lyrics with the song</b>
        <span>Press Start, then tap the button (or press Space) the moment each line begins.</span>
      </div>
      <audio
        ref={audio}
        src={src}
        controls
        preload="auto"
        onTimeUpdate={(event) => setNow(event.currentTarget.currentTime)}
      />
      <div className="lyrics-sync-actions">
        <button type="button" onClick={start}>{started ? "↺ Start again" : "▶ Start"}</button>
        <button type="button" onClick={undo} disabled={!started || next === 0}>↶ Undo last</button>
        <span className="lyrics-sync-count">{Math.min(next, sung.length)} of {sung.length} lines · {clock(now)}</span>
      </div>
      <button
        ref={tapButton}
        type="button"
        className="lyrics-sync-tap"
        onClick={tap}
        disabled={!started || done}
      >
        {!started ? "Press Start first" : done ? "All lines timed ✓" : <>Tap when this line starts:<b lang="am">{lines[sung[next]]?.text}</b></>}
      </button>
      <ol className="lyrics-sync-lines" lang="am">
        {lines.map((line, index) => line.text ? (
          <li key={index} className={index === sung[next] ? "next" : times[index] !== null ? "timed" : ""}>
            <span className="lyrics-sync-time">{times[index] !== null ? lyricStamp(times[index] as number).slice(1, -1) : "–"}</span>
            {line.text}
          </li>
        ) : <li key={index} className="gap" aria-hidden="true" />)}
      </ol>
      <div className="lyrics-sync-actions">
        <button type="button" className="lyrics-sync-save" onClick={save} disabled={!allTimed}>Use these timings</button>
        <button type="button" onClick={() => onDone(plainLyrics(lyrics))}>Remove all timings</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
      {!allTimed && started && !done && <small className="lyrics-sync-hint">Without timings, lines are spread evenly over the song for the recipient.</small>}
    </div>
  );
}
