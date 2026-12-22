"use client";

import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";
import { useQrCamera } from "../components/useQrCamera";
import { findScannedOrder } from "../lib/orderLookup";
import type { ShopOrder } from "../lib/shop";

// Scan a parcel (Admin → Orders, and the delivery page): point the camera at the QR printed on a
// parcel or a gift card (or type the order number) and that order opens.

type Props = {
  orders: ShopOrder[];
  onFound: (order: ShopOrder) => void;
  onClose: () => void;
  /** What to say when it's a Mesob code but not one of these orders. */
  missingText?: string;
  /** Short line under the title. */
  intro?: string;
};

export default function OrderScanner({ orders, onFound, onClose, missingText, intro }: Props) {
  const [error, setError] = useState("");
  const [code, setCode] = useState("");

  function open(text: string): boolean {
    const result = findScannedOrder(text, orders);
    if (result.kind === "found") {
      setError("");
      onFound(result.order);
      return true;
    }
    setError(result.kind === "missing"
      ? missingText ?? "That's a Mesob code, but its order isn't in your list. It may be for another city, or too old to be shown."
      : "That QR isn't one Mesob prints. Scan the QR on the parcel or the gift card.");
    return false;
  }

  const camera = useQrCamera(open);
  const { videoRef, canvasRef, scanning, starting, supported, start, stop } = camera;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Open the camera straight away: that's what the button was for.
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    void start().then((ok) => { if (!ok) setError("The camera couldn't be used. Allow camera access, take a photo of the QR, or type the order number."); });
  }, [start]);

  async function scanPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      const value = await camera.readPhoto(file);
      if (!value) setError("No QR code found in that photo. Fill the frame with the code and try again.");
      else open(value);
    } catch {
      setError("That photo couldn't be read. Try another one.");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) return setError("Type an order number, a tracking number or a gift message code.");
    open(code);
  }

  return (
    <div className="order-details-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="order-details order-scanner" role="dialog" aria-modal="true" aria-label="Scan a parcel">
        <header className="order-details-head">
          <div>
            <p className="eyebrow">Orders</p>
            <h2>Scan a parcel</h2>
            <span>{intro ?? "Point the camera at the QR on the parcel or gift card."}</span>
          </div>
          <button type="button" className="order-details-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className={`scan-viewfinder${scanning ? " live" : ""}`}>
          <video ref={videoRef} muted playsInline autoPlay aria-label="Camera view for scanning the QR code" />
          {!scanning && (
            <div className="scan-placeholder" aria-hidden="true">
              <svg viewBox="0 0 48 48"><path d="M6 16V6h10M32 6h10v10M42 32v10H32M16 42H6V32M14 14h8v8h-8zM26 14h8v8h-8zM14 26h8v8h-8zM28 28h6v6h-6z" /></svg>
            </div>
          )}
          {scanning && <span className="scan-frame" aria-hidden="true" />}
        </div>
        <canvas ref={canvasRef} hidden />
        <div className="scan-actions">
          {scanning
            ? <button type="button" className="button button-outline" onClick={stop}>Stop camera</button>
            : supported && <button type="button" className="button button-dark" onClick={() => { setError(""); void start(); }} disabled={starting}>{starting ? "Starting camera…" : "Scan with camera"} <span>◎</span></button>}
          <label className="button button-outline scan-photo">
            <input type="file" accept="image/*" capture="environment" onChange={(event) => void scanPhoto(event)} />
            Take or choose a photo of the QR
          </label>
        </div>
        {error && <p className="form-error scan-error" role="alert">{error}</p>}
        <form className="order-scanner-code" onSubmit={submit} noValidate>
          <label className="field-label">Or type it <span>Order number (MB-…), tracking number or gift message code</span>
            <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="MB-12345678-AB12" autoComplete="off" spellCheck={false} />
          </label>
          <button type="submit" className="button button-dark">Open the order <span>→</span></button>
        </form>
      </section>
    </div>
  );
}
