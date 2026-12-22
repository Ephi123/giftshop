"use client";

import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { giftShortUrl } from "../lib/giftLink";
import { useT } from "./Preferences";
import { qrLogo } from "./qrLogo";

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
  canSave = true,
}: {
  giftId: string;
  recipientName?: string;
  messageCode?: string;
  compact?: boolean;
  onPrint?: () => void;
  /** false: no download or print (Admin, once the parcel has shipped). */
  canSave?: boolean;
}) {
  const t = useT();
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
      <p className="gift-qr-kicker">♥ {t("A gift for {name}", { name: recipientName || t("you") })}</p>
      <div className="gift-qr-code">
        <QRCodeSVG
          value={url}
          size={compact ? 148 : 200}
          level="H"
          imageSettings={qrLogo(compact ? 148 : 200)}
          marginSize={4}
          bgColor="#ffffff"
          fgColor="#000000"
          title={t("Scan with your phone camera when your gift arrives")}
        />
      </div>
      <ol className="gift-qr-steps">
        <li>{t("Open your phone's camera")}</li>
        <li>{t("Point it at the code")}</li>
        <li>{t("Tap the link that appears")}</li>
      </ol>
      <p className="gift-qr-url">{displayUrl}</p>
      {messageCode && (
        <p className="gift-qr-code-line">
          {t("Your gift code:")} <span className="gift-qr-message-code">{messageCode}</span> · {t("No QR app? Open {url} and type it", { url: scanUrl })}
        </p>
      )}
      {isLocal && (
        <p className="gift-qr-warning">
          This QR points to a local address that phones can&apos;t open. Set <code>NEXT_PUBLIC_SITE_URL</code> to your real website address before printing.
        </p>
      )}
      {canSave && (
        <div className="gift-qr-actions">
          <button type="button" onClick={download}>{t("Download PNG")}</button>
          {onPrint && <button type="button" onClick={onPrint}>{t("Print card")}</button>}
        </div>
      )}
      {/* High-resolution copy used only for the PNG download. */}
      <div ref={canvasHolder} className="gift-qr-hidden" aria-hidden="true">
        <QRCodeCanvas value={url} size={900} level="H" marginSize={4} bgColor="#ffffff" fgColor="#000000" imageSettings={qrLogo(900)} />
      </div>
    </div>
  );
}
