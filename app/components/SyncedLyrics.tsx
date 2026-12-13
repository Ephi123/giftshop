"use client";

import { useEffect, useMemo, useRef } from "react";
import { lyricTimeline } from "../lib/musicCards";

// Lyrics that follow the song: the line being sung is highlighted and kept in the
// middle of the box. Tapping a line jumps the song there.

type Props = {
  lyrics: string;
  time: number;
  duration: number;
  /** Whether the song has started; before that no line is highlighted. */
  started: boolean;
  onSeek?: (seconds: number) => void;
  seekLabel?: string;
};

export default function SyncedLyrics({ lyrics, time, duration, started, onSeek, seekLabel = "Play from here" }: Props) {
  const lines = useMemo(() => lyricTimeline(lyrics, duration), [lyrics, duration]);
  const box = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  let active = -1;
  if (started) for (let index = 0; index < lines.length; index += 1) if (lines[index].start <= time + 0.15) active = index;

  useEffect(() => {
    const container = box.current;
    const line = lineRefs.current[active];
    if (!container || !line) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({ top: line.offsetTop - container.clientHeight / 2 + line.clientHeight / 2, behavior: reduced ? "auto" : "smooth" });
  }, [active]);

  if (!lines.length) return null;
  return (
    <div className="synced-lyrics" ref={box} lang="am">
      {lines.map((line, index) => (
        <button
          type="button"
          key={index}
          ref={(element) => { lineRefs.current[index] = element; }}
          className={`lyric-line${index === active ? " active" : index < active ? " sung" : ""}`}
          aria-current={index === active ? "true" : undefined}
          onClick={() => Number.isFinite(line.start) && onSeek?.(line.start)}
          title={seekLabel}
        >
          {line.text}
        </button>
      ))}
    </div>
  );
}
