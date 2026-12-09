"use client";

import { useEffect, useRef, useState } from "react";

const maxSeconds = 60;

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

/** Records a short voice note in the browser and hands it back as a File. */
export default function VoiceRecorder({ onRecorded, disabled }: { onRecorded: (file: File) => void; disabled?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setSupported(typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && !!pickMimeType());
    return () => stopEverything();
  }, []);

  function stopEverything() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function start() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        stopEverything();
        setRecording(false);
        const type = (recorder.mimeType || mimeType).split(";")[0] || "audio/webm";
        const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type });
        if (!blob.size) {
          setError("Nothing was recorded. Check your microphone and try again.");
          return;
        }
        onRecorded(new File([blob], `voice-note.${extension}`, { type }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setSeconds((current) => {
          if (current + 1 >= maxSeconds) recorder.state === "recording" && recorder.stop();
          return current + 1;
        });
      }, 1000);
    } catch {
      stopEverything();
      setError("Microphone access was blocked. Allow it in your browser, or upload a file instead.");
    }
  }

  function stop() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  if (!supported) return null;
  return (
    <div className="voice-recorder">
      {recording ? (
        <button type="button" className="record-button recording" onClick={stop}>
          <span className="record-dot" aria-hidden="true" />
          Stop recording · {String(Math.floor(seconds / 60)).padStart(1, "0")}:{String(seconds % 60).padStart(2, "0")} / 1:00
        </button>
      ) : (
        <button type="button" className="record-button" onClick={() => void start()} disabled={disabled}>
          <span className="record-mic" aria-hidden="true">●</span>
          Record a voice note here
        </button>
      )}
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  );
}
