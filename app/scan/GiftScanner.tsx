"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { formatGiftCode, normalizeGiftCode } from "../lib/giftCode";
import { PreferenceToggles, useT } from "../components/Preferences";

type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Turns whatever a QR holds into a page on this site, or null if it isn't a
 * Mesbo gift. Only our own gift paths are followed, never an outside address.
 */
function giftPathFrom(text: string): string | null {
  const value = text.trim();
  const typed = normalizeGiftCode(value);
  if (typed) return `/m/${typed}`;
  let url: URL;
  try {
    url = new URL(value, window.location.origin);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const path = url.pathname.replace(/\/+$/, "");
  if (/^\/g\/[0-9A-Za-z]{1,22}$/.test(path)) return path;
  if (new RegExp(`^/gift/${uuid}$`, "i").test(path)) return path;
  const messageCode = path.match(/^\/m\/([0-9A-Za-z-]{8,9})$/)?.[1];
  if (messageCode && normalizeGiftCode(messageCode)) return `/m/${normalizeGiftCode(messageCode)}`;
  return null;
}

async function decodeWithJsQr(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement, thorough: boolean) {
  const { default: jsQR } = await import("jsqr");
  const scale = Math.min(1, (thorough ? 1280 : 720) / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(image.data, image.width, image.height, { inversionAttempts: thorough ? "attemptBoth" : "dontInvert" })?.data || null;
}

export default function GiftScanner({ missingCode }: { missingCode: string }) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const doneRef = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [found, setFound] = useState(false);
  const [error, setError] = useState(() => missingCode ? t("We couldn't find a gift with the code {code}. Check the code in your SMS and try again.", { code: formatGiftCode(missingCode.toUpperCase()) }) : "");
  const [code, setCode] = useState("");
  const [cameraSupported, setCameraSupported] = useState(true);

  useEffect(() => {
    setCameraSupported(Boolean(navigator.mediaDevices?.getUserMedia));
    return () => stopCamera();
  }, []);

  function stopCamera() {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }

  function open(text: string): boolean {
    const path = giftPathFrom(text);
    if (!path) {
      setError("That QR code isn't a Mesbo gift. Scan the code on the gift card, or type your message code below.");
      return false;
    }
    doneRef.current = true;
    stopCamera();
    setFound(true);
    setError("");
    if (navigator.vibrate) navigator.vibrate(80);
    window.location.assign(path);
    return true;
  }

  async function startCamera() {
    setError("");
    setStarting(true);
    doneRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      setScanning(true);
      const video = videoRef.current;
      if (!video) throw new Error("no video");
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      const NativeDetector = (window as unknown as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
      let detector: Detector | null = null;
      if (NativeDetector) {
        try {
          detector = new NativeDetector({ formats: ["qr_code"] });
        } catch {
          detector = null;
        }
      }
      let lastRun = 0;
      let lastBadValue = "";
      const tick = async (time: number) => {
        if (doneRef.current || !streamRef.current) return;
        frameRef.current = requestAnimationFrame((next) => void tick(next));
        if (busyRef.current || time - lastRun < 160 || video.readyState < 2 || !canvasRef.current) return;
        busyRef.current = true;
        lastRun = time;
        try {
          let value: string | null = null;
          if (detector) {
            const codes = await detector.detect(video).catch(() => []);
            value = codes[0]?.rawValue || null;
          } else {
            value = await decodeWithJsQr(video, video.videoWidth, video.videoHeight, canvasRef.current, false);
          }
          // Keep scanning past a QR that isn't ours, but say so once.
          if (value && value !== lastBadValue && !open(value)) lastBadValue = value;
        } finally {
          busyRef.current = false;
        }
      };
      frameRef.current = requestAnimationFrame((time) => void tick(time));
    } catch {
      stopCamera();
      setError("We couldn't use your camera. Allow camera access in your browser, take a photo of the QR instead, or type your message code.");
    } finally {
      setStarting(false);
    }
  }

  async function scanPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canvasRef.current) return;
    setError("");
    try {
      const bitmap = await createImageBitmap(file);
      const value = await decodeWithJsQr(bitmap, bitmap.width, bitmap.height, canvasRef.current, true);
      bitmap.close();
      if (!value) {
        setError("We couldn't find a QR code in that photo. Hold the phone steady, fill the frame with the code and try again.");
        return;
      }
      open(value);
    } catch {
      setError("That photo couldn't be read. Try another photo, or type your message code.");
    }
  }

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeGiftCode(code);
    if (!normalized) {
      setError("Message codes are 8 letters and numbers, like K7QM-3XHP. You'll find it in your SMS and under the QR code.");
      return;
    }
    open(normalized);
  }

  return (
    <main className="recipient-page">
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> {t("GIFT SCANNER")}</span>
        <PreferenceToggles />
      </header>
      <section className="recipient-card scan-card">
        <p className="recipient-kicker">{t("YOUR GIFT HAS A MESSAGE")}</p>
        <h1>{t("Scan the QR")}<br /><em>{t("on your gift.")}</em></h1>
        <p className="scan-intro">{t("Point your camera at the QR code that came with your gift. We'll open your private message.")}</p>

        <div className={`scan-viewfinder${scanning ? " live" : ""}${found ? " found" : ""}`}>
          <video ref={videoRef} muted playsInline autoPlay aria-label={t("Camera view for scanning the QR code")} />
          {!scanning && (
            <div className="scan-placeholder" aria-hidden="true">
              <svg viewBox="0 0 48 48"><path d="M6 16V6h10M32 6h10v10M42 32v10H32M16 42H6V32M14 14h8v8h-8zM26 14h8v8h-8zM14 26h8v8h-8zM28 28h6v6h-6z" /></svg>
            </div>
          )}
          {scanning && <span className="scan-frame" aria-hidden="true" />}
          {found && <span className="scan-found" role="status">✓ {t("Gift found. Opening your message…")}</span>}
        </div>
        <canvas ref={canvasRef} hidden />

        <div className="scan-actions">
          {!scanning ? (
            cameraSupported && (
              <button type="button" className="button button-dark" onClick={() => void startCamera()} disabled={starting || found}>
                {starting ? t("Starting camera…") : t("Scan with camera")} <span>◎</span>
              </button>
            )
          ) : (
            <button type="button" className="button button-outline" onClick={stopCamera}>{t("Stop camera")}</button>
          )}
          <label className="button button-outline scan-photo">
            <input type="file" accept="image/*" capture="environment" onChange={(event) => void scanPhoto(event)} />
            {t("Take or choose a photo of the QR")}
          </label>
        </div>

        {error && <p className="form-error scan-error" role="alert">{t(error)}</p>}

        <div className="signin-divider scan-divider"><span>{t("or type your message code")}</span></div>
        <form className="scan-code-form" onSubmit={submitCode} noValidate>
          <label className="field-label">{t("Message code")} <span>{t("FROM YOUR SMS")}</span>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, 9))}
              placeholder="K7QM-3XHP"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
              aria-describedby="scan-code-hint"
            />
          </label>
          <button type="submit" className="button button-dark" disabled={found}>{t("Open my gift")} <span>→</span></button>
          <small id="scan-code-hint">{t("You'll still confirm your phone number and the password from the sender.")}</small>
        </form>
      </section>
      <footer className="recipient-footer">
        <a href="/">Mesbo · መስቦ</a>
        <span>{t("Made with a little extra love")} <b>♥</b></span>
      </footer>
    </main>
  );
}
