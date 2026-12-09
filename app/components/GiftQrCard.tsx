"use client";

import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { giftShortUrl } from "../lib/giftLink";

/**
 * Printable QR card for a gift message.
 * Plain black-on-white squares, a wide quiet zone and a short link make it
 * readable by the built-in camera on any modern iPhone or Android phone.
 */
export default function GiftQrCard({
  giftId,
  recipientName,
  messageCode,
  compact = false,
  onPrint,
}: {
  giftId: string;
  recipientName?: string;
  messageCode?: string;
  compact?: boolean;
  onPrint?: () => void;
}) {
  const [origin, setOrigin] = useState("");
  const canvasHolder = useRef<HTMLDivElement>(null);

  useEffect(() => setOrigin(window.location.origin), []);
  if (!origin) return null;

  const url = giftShortUrl(giftId, origin);
  const displayUrl = url.replace(/^https?:\/\//, "");
  const isLocal = /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(url);
  const scanUrl = `${url.replace(/\/g\/[^/]+$/, "")}/scan`.replace(/^https?:\/\//, "");

  function download() {
    const canvas = canvasHolder.current?.querySelector("canvas");
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `mesbo-gift-qr${recipientName ? `-${recipientName.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}` : ""}.png`;
    link.click();
  }

  return (
    <div className={`gift-qr-card${compact ? " compact" : ""}`}>
      <p className="gift-qr-kicker">♥ A message for {recipientName || "you"}</p>
      <div className="gift-qr-code">
        <QRCodeSVG
          value={url}
          size={compact ? 148 : 200}
          level="Q"
          marginSize={4}
          bgColor="#ffffff"
          fgColor="#000000"
          title="Scan with your phone camera to open the gift message"
        />
      </div>
      <ol className="gift-qr-steps">
        <li>Open your phone&apos;s <b>camera</b></li>
        <li>Point it at the code</li>
        <li>Tap the link that appears</li>
      </ol>
      <p className="gift-qr-url">{displayUrl}</p>
      {messageCode && (
        <p className="gift-qr-code-line">
          No QR app? Open <b>{scanUrl}</b> and type <span className="gift-qr-message-code">{messageCode}</span>
        </p>
      )}
      {isLocal && (
        <p className="gift-qr-warning">
          This QR points to a local address that phones can&apos;t open. Set <code>NEXT_PUBLIC_SITE_URL</code> to your real website address before printing.
        </p>
      )}
      <div className="gift-qr-actions">
        <button type="button" onClick={download}>Download PNG</button>
        {onPrint && <button type="button" onClick={onPrint}>Print card</button>}
      </div>
      {/* High-resolution copy used only for the PNG download. */}
      <div ref={canvasHolder} className="gift-qr-hidden" aria-hidden="true">
        <QRCodeCanvas value={url} size={900} level="Q" marginSize={4} bgColor="#ffffff" fgColor="#000000" />
      </div>
    </div>
  );
}
