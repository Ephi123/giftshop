"use client";

import { useEffect, useRef, useState } from "react";
import { limits } from "../lib/validation";
import { useT } from "./Preferences";

type Kind = "audio" | "video";

const settings: Record<Kind, { maxSeconds: number; mimeTypes: string[] }> = {
  // Low bitrates keep a full-length clip under the 2 MB message limit.
  audio: {
    maxSeconds: 60,
    mimeTypes: ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"],
  },
  video: {
    maxSeconds: 30,
    mimeTypes: ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"],
  },
};

function pickMimeType(kind: Kind): string {
  if (typeof MediaRecorder === "undefined") return "";
  return settings[kind].mimeTypes.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Records a short voice note or selfie video in the browser and hands it back as a File.
 * Video opens a camera preview first so the person can frame the shot, then records.
 */
export default function MessageRecorder({
  kind,
  onRecorded,
  disabled,
  label,
  maxSeconds: maxSecondsOverride,
  maxBytes = limits.giftMediaBytes,
  audioBitsPerSecond = 64_000,
}: {
  kind: Kind;
  onRecorded: (file: File) => void;
  disabled?: boolean;
  label?: string;
  /** Longest recording allowed; defaults to 60 s for voice and 30 s for video. */
  maxSeconds?: number;
  /** Recording stops before the file passes this size. */
  maxBytes?: number;
  audioBitsPerSecond?: number;
}) {
  const t = useT();
  const [supported, setSupported] = useState(false);
  const [phase, setPhase] = useState<"idle" | "preview" | "recording">("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const maxSeconds = maxSecondsOverride ?? settings[kind].maxSeconds;

  useEffect(() => {
    setSupported(typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && !!pickMimeType(kind));
    return () => stopEverything();
  }, [kind]);

  useEffect(() => {
    if (videoRef.current && streamRef.current && phase !== "idle") {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => undefined);
    }
  }, [phase]);

  function stopEverything() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  async function openStream(facingMode: "user" | "environment" = facing) {
    stopEverything();
    return navigator.mediaDevices.getUserMedia(kind === "video"
      ? {
          audio: { echoCancellation: true, noiseSuppression: true },
          video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } },
        }
      : { audio: true });
  }

  async function openCamera(facingMode: "user" | "environment" = facing) {
    setError("");
    try {
      streamRef.current = await openStream(facingMode);
      setPhase("preview");
    } catch {
      stopEverything();
      setPhase("idle");
      setError("Camera access was blocked. Allow the camera and microphone in your browser, or upload a file instead.");
    }
  }

  async function flipCamera() {
    const next = facing === "user" ? "environment" : "user";
    setFacing(next);
    await openCamera(next);
  }

  async function start() {
    setError("");
    try {
      if (!streamRef.current) streamRef.current = await openStream();
      const stream = streamRef.current;
      const mimeType = pickMimeType(kind);
      const recorder = new MediaRecorder(stream, kind === "video"
        ? { mimeType, videoBitsPerSecond: 380_000, audioBitsPerSecond: 48_000 }
        : { mimeType, audioBitsPerSecond });
      const chunks: Blob[] = [];
      let bytes = 0;
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        chunks.push(event.data);
        bytes += event.data.size;
        // Stop early rather than produce a file that is too big to send.
        if (bytes > maxBytes * 0.9 && recorder.state === "recording") recorder.stop();
      };
      recorder.onstop = () => {
        stopEverything();
        setPhase("idle");
        const type = (recorder.mimeType || mimeType).split(";")[0] || (kind === "video" ? "video/webm" : "audio/webm");
        const extension = type.includes("mp4") ? (kind === "video" ? "mp4" : "m4a") : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type });
        if (!blob.size) {
          setError(kind === "video"
            ? "Nothing was recorded. Check your camera and try again."
            : "Nothing was recorded. Check your microphone and try again.");
          return;
        }
        onRecorded(new File([blob], `${kind === "video" ? "video-message" : "voice-note"}.${extension}`, { type }));
      };
      recorderRef.current = recorder;
      recorder.start(1000);
      setSeconds(0);
      setPhase("recording");
      timerRef.current = window.setInterval(() => {
        setSeconds((current) => {
          if (current + 1 >= maxSeconds && recorder.state === "recording") recorder.stop();
          return current + 1;
        });
      }, 1000);
    } catch {
      stopEverything();
      setPhase("idle");
      setError(kind === "video"
        ? "Camera access was blocked. Allow the camera and microphone in your browser, or upload a file instead."
        : "Microphone access was blocked. Allow it in your browser, or upload a file instead.");
    }
  }

  function stop() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function cancel() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    stopEverything();
    setPhase("idle");
  }

  if (!supported) return null;

  if (kind === "video" && phase !== "idle") {
    return (
      <div className="video-recorder">
        <div className="video-recorder-stage">
          <video ref={videoRef} muted playsInline autoPlay className={facing === "user" ? "mirrored" : ""} />
          {phase === "recording" && (
            <span className="video-recorder-timer"><span className="record-dot" aria-hidden="true" /> {clock(seconds)} / {clock(maxSeconds)}</span>
          )}
        </div>
        <div className="video-recorder-actions">
          {phase === "preview" ? (
            <>
              <button type="button" className="record-button record-start" onClick={() => void start()}>
                <span className="record-mic" aria-hidden="true">●</span> {t("Start recording")}
              </button>
              <button type="button" className="record-button" onClick={() => void flipCamera()}>{t("Flip camera")}</button>
              <button type="button" className="text-button" onClick={cancel}>{t("Cancel")}</button>
            </>
          ) : (
            <button type="button" className="record-button recording" onClick={stop}>
              <span className="record-dot" aria-hidden="true" /> {t("Stop and use this video")}
            </button>
          )}
        </div>
        {error && <span className="field-error" role="alert">{t(error)}</span>}
      </div>
    );
  }

  return (
    <div className="voice-recorder">
      {phase === "recording" ? (
        <button type="button" className="record-button recording" onClick={stop}>
          <span className="record-dot" aria-hidden="true" />
          {t("Stop recording")} · {clock(seconds)} / {clock(maxSeconds)}
        </button>
      ) : (
        <button
          type="button"
          className="record-button"
          onClick={() => void (kind === "video" ? openCamera() : start())}
          disabled={disabled}
        >
          <span className="record-mic" aria-hidden="true">{kind === "video" ? "▶" : "●"}</span>
          {label || (kind === "video" ? t("Record a video") : t("Record a voice note"))}
        </button>
      )}
      {error && <span className="field-error" role="alert">{t(error)}</span>}
    </div>
  );
}
