"use client";

import { ChangeEvent, FormEvent, useState } from "react";
import { formatGiftCode, normalizeGiftCode } from "../lib/giftCode";
import { PreferenceToggles, useT } from "../components/Preferences";
import { useQrCamera } from "../components/useQrCamera";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Turns whatever a QR holds into a page on this site, or null if it isn't a
 * Mesob gift. Only our own gift paths are followed, never an outside address.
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

export default function GiftScanner({ missingCode }: { missingCode: string }) {
  const t = useT();
  const [found, setFound] = useState(false);
  const [error, setError] = useState(() => missingCode ? t("We couldn't find a gift with the code {code}. Check the code in your SMS and try again.", { code: formatGiftCode(missingCode.toUpperCase()) }) : "");
  const [code, setCode] = useState("");
  const camera = useQrCamera((text) => open(text));
  const { videoRef, canvasRef, scanning, starting } = camera;
  const cameraSupported = camera.supported;
  const stopCamera = camera.stop;

  function open(text: string): boolean {
    const path = giftPathFrom(text);
    if (!path) {
      setError("That QR code isn't a Mesob gift. Scan the code on the gift card, or type your message code below.");
      return false;
    }
    stopCamera();
    setFound(true);
    setError("");
    window.location.assign(path);
    return true;
  }

  async function startCamera() {
    setError("");
    if (!(await camera.start())) {
      setError("We couldn't use your camera. Allow camera access in your browser, take a photo of the QR instead, or type your message code.");
    }
  }

  async function scanPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      const value = await camera.readPhoto(file);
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
          <span className="brand-en">Mesob</span><span className="brand-am" lang="am">መሶብ</span>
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
        <a href="/">Mesob · መሶብ</a>
        <span>{t("Made with a little extra love")} <b>♥</b></span>
      </footer>
    </main>
  );
}
