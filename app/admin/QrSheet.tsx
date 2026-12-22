"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { QRCodeCanvas } from "qrcode.react";
import MesobMark from "../components/MesobMark";
import { QR_LOGO_SHARE, QR_LOGO_SRC, qrLogo } from "../components/qrLogo";
import { useT } from "../components/Preferences";

/**
 * A sheet of QR cards for several orders at once: the admin picks how many cards go on one
 * A4 page, then prints the pages or saves them as a PDF. Each page is drawn once onto a
 * canvas, so what prints is exactly what the PDF holds, and Amharic names use the
 * computer's own fonts (a PDF font would need Ethiopic letters built in).
 */

export type QrSheetEntry = {
  id: string;
  orderNumber: string;
  name: string;
  url: string;
  kind: "gift" | "tracking";
};

export const qrSheetLayouts = [
  { perPage: 1, cols: 1, rows: 1 },
  { perPage: 2, cols: 1, rows: 2 },
  { perPage: 4, cols: 2, rows: 2 },
  { perPage: 6, cols: 2, rows: 3 },
  { perPage: 8, cols: 2, rows: 4 },
  { perPage: 12, cols: 3, rows: 4 },
] as const;

const PER_PAGE_KEY = "mesob-qr-sheet-per-page";
// The code is drawn with its middle cleared; the sheet then draws the logo there itself.
const TRANSPARENT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
// A4 at 200 dots per inch: sharp enough for small QR codes, small enough to save quickly.
const DPI = 200;
const MM = DPI / 25.4;
const PAGE_W = Math.round(210 * MM);
const PAGE_H = Math.round(297 * MM);
const MARGIN = Math.round(8 * MM);
const FONT = "'Segoe UI', 'Nyala', 'Ebrima', 'Noto Sans Ethiopic', system-ui, sans-serif";
const SERIF = "Georgia, 'Nyala', 'Ebrima', 'Noto Serif Ethiopic', serif";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The logo could not be drawn."));
    image.src = src;
  });
}

/** Writes text that shrinks until it fits, then ends in "…" if it still doesn't. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, size: number, weight: string, family = FONT) {
  let px = size;
  const minPx = Math.max(10, size * 0.6);
  ctx.font = `${weight} ${px}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && px > minPx) {
    px -= 1;
    ctx.font = `${weight} ${px}px ${family}`;
  }
  let shown = text;
  while (shown.length > 1 && ctx.measureText(shown).width > maxWidth) shown = `${shown.slice(0, -2)}…`;
  ctx.fillText(shown, x, y);
}

type Texts = { giftFor: string; order: string; scan: string; track: string };

function drawCard(ctx: CanvasRenderingContext2D, entry: QrSheetEntry, qr: HTMLCanvasElement | null, logo: HTMLImageElement, qrMark: HTMLImageElement, host: string, texts: Texts, x: number, y: number, w: number, h: number) {
  const unit = Math.min(w, h * 0.8);
  const pad = Math.round(unit * 0.06);
  ctx.save();
  // A dashed cut line around each card.
  ctx.strokeStyle = "#9a9a9a";
  ctx.lineWidth = Math.max(2, Math.round(MM * 0.3));
  ctx.setLineDash([Math.round(MM * 2), Math.round(MM * 1.4)]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);

  const innerW = w - pad * 2;
  const cx = x + w / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // Logo and name, with the website under them.
  const logoH = Math.round(unit * 0.15);
  const logoW = Math.round(logoH * (136 / 154));
  const brandPx = Math.round(unit * 0.085);
  ctx.font = `600 ${brandPx}px ${SERIF}`;
  const brandW = ctx.measureText("Mesob").width;
  const rowW = logoW + Math.round(unit * 0.025) + brandW;
  const rowX = cx - rowW / 2;
  let top = y + pad;
  ctx.drawImage(logo, rowX, top, logoW, logoH);
  ctx.fillStyle = "#1d1a17";
  ctx.textAlign = "left";
  ctx.fillText("Mesob", rowX + logoW + Math.round(unit * 0.025), top + logoH * 0.72);
  ctx.textAlign = "center";
  top += logoH + Math.round(unit * 0.045);
  ctx.fillStyle = "#5d574f";
  fitText(ctx, host, cx, top, innerW, Math.round(unit * 0.042), "500");

  // Who it's for.
  top += Math.round(unit * 0.085);
  ctx.fillStyle = "#1d1a17";
  const forLine = entry.kind === "gift" ? `♥ ${texts.giftFor.replace("{name}", entry.name)}` : entry.name;
  fitText(ctx, forLine, cx, top, innerW, Math.round(unit * 0.062), "700");

  // The code, as big as the space left allows.
  const bottomRoom = Math.round(unit * 0.17);
  const qrTop = top + Math.round(unit * 0.075);
  const qrSize = Math.max(40, Math.min(innerW * 0.82, y + h - pad - bottomRoom - qrTop));
  const qrX = cx - qrSize / 2;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qrX - qrSize * 0.06, qrTop - qrSize * 0.06, qrSize * 1.12, qrSize * 1.12);
  if (qr) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, qrX, qrTop, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;
    const mark = qrSize * QR_LOGO_SHARE;
    ctx.drawImage(qrMark, qrX + (qrSize - mark) / 2, qrTop + (qrSize - mark) / 2, mark, mark);
  }

  // How to use it, and which order it belongs to.
  let below = qrTop + qrSize + Math.round(unit * 0.07);
  ctx.fillStyle = "#3c3732";
  fitText(ctx, entry.kind === "gift" ? texts.scan : texts.track, cx, below, innerW, Math.round(unit * 0.04), "500");
  below += Math.round(unit * 0.055);
  ctx.fillStyle = "#8a8279";
  fitText(ctx, `${entry.url.replace(/^https?:\/\//, "")} · ${texts.order.replace("{number}", entry.orderNumber)}`, cx, below, innerW, Math.round(unit * 0.032), "500");
  ctx.restore();
}

/** A PDF with one full-page JPEG on each A4 page. */
export function pagesToPdf(pages: string[]): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body();
    push("\nendobj\n");
  };
  const width = 595.28;
  const height = 841.89;
  const count = pages.length;
  const pageIds = pages.map((_, index) => 3 + index * 3);
  push("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  object(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () => push(`<< /Type /Pages /Count ${count} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`));
  pages.forEach((dataUrl, index) => {
    const pageId = pageIds[index];
    const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
    const jpeg = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) jpeg[i] = binary.charCodeAt(i);
    const draw = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
    object(pageId, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${pageId + 2} 0 R >> >> /Contents ${pageId + 1} 0 R >>`));
    object(pageId + 1, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    object(pageId + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${PAGE_W} /Height ${PAGE_H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
      push(jpeg);
      push("\nendstream");
    });
  });
  const xref = length;
  const total = 3 + count * 3;
  let table = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let id = 1; id < total; id += 1) table += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  push(`${table}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}

export default function QrSheet({ entries, onRemove, onClear }: { entries: QrSheetEntry[]; onRemove: (id: string) => void; onClear: () => void }) {
  const t = useT();
  const [perPage, setPerPage] = useState(4);
  const [pages, setPages] = useState<string[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [problem, setProblem] = useState("");
  const [printing, setPrinting] = useState(false);
  const qrHolder = useRef<HTMLDivElement>(null);
  const logoHolder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = Number(window.localStorage.getItem(PER_PAGE_KEY));
    if (qrSheetLayouts.some((layout) => layout.perPage === saved)) setPerPage(saved);
  }, []);

  const layout = qrSheetLayouts.find((item) => item.perPage === perPage) ?? qrSheetLayouts[2];
  const pageCount = Math.ceil(entries.length / layout.perPage);
  const texts = useMemo<Texts>(() => ({
    giftFor: t("A gift for {name}", { name: "{name}" }),
    order: t("Order {number}", { number: "{number}" }),
    scan: t("Scan with your phone camera when your gift arrives"),
    track: t("Scan to follow this order"),
  }), [t]);
  const key = `${perPage}|${entries.map((entry) => entry.id).join(",")}|${texts.giftFor}`;

  // Draw the pages again whenever the list or the layout changes.
  useEffect(() => {
    let cancelled = false;
    setProblem("");
    if (!entries.length) { setPages([]); return; }
    setDrawing(true);
    const timer = window.setTimeout(async () => {
      try {
        const svg = logoHolder.current?.querySelector("svg");
        if (!svg) throw new Error("no logo");
        const markup = svg.outerHTML.includes("xmlns=") ? svg.outerHTML : svg.outerHTML.replace("<svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"");
        const logo = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
        const qrMark = await loadImage(QR_LOGO_SRC);
        const host = (() => { try { return new URL(entries[0].url).host; } catch { return window.location.host; } })();
        const cellW = (PAGE_W - MARGIN * 2) / layout.cols;
        const cellH = (PAGE_H - MARGIN * 2) / layout.rows;
        // Cards keep a sensible shape: one card on a page isn't stretched to the whole sheet.
        const cardW = Math.min(cellW, cellH * 0.9);
        const cardH = Math.min(cellH, cardW * 1.35);
        const drawn: string[] = [];
        for (let page = 0; page < Math.ceil(entries.length / layout.perPage); page += 1) {
          const canvas = document.createElement("canvas");
          canvas.width = PAGE_W;
          canvas.height = PAGE_H;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("no canvas");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, PAGE_W, PAGE_H);
          entries.slice(page * layout.perPage, (page + 1) * layout.perPage).forEach((entry, index) => {
            const col = index % layout.cols;
            const row = Math.floor(index / layout.cols);
            const x = MARGIN + col * cellW + (cellW - cardW) / 2;
            const y = MARGIN + row * cellH + (cellH - cardH) / 2;
            const qr = qrHolder.current?.querySelector<HTMLCanvasElement>(`canvas[data-qr="${entry.id}"]`) ?? null;
            drawCard(ctx, entry, qr, logo, qrMark, host, texts, Math.round(x), Math.round(y), Math.round(cardW), Math.round(cardH));
          });
          drawn.push(canvas.toDataURL("image/jpeg", 0.92));
        }
        if (!cancelled) setPages(drawn);
      } catch {
        if (!cancelled) setProblem(t("The QR sheet could not be drawn. Try again."));
      } finally {
        if (!cancelled) setDrawing(false);
      }
    }, 60);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  function choose(value: number) {
    setPerPage(value);
    window.localStorage.setItem(PER_PAGE_KEY, String(value));
  }

  function print() {
    if (!pages.length) return;
    setPrinting(true);
    document.body.classList.add("printing-qr-sheet");
    const done = () => {
      document.body.classList.remove("printing-qr-sheet");
      setPrinting(false);
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.setTimeout(() => window.print(), 150);
  }

  function downloadPdf() {
    if (!pages.length) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(pagesToPdf(pages));
    link.download = `mesob-qr-codes-${new Date().toISOString().slice(0, 10)}.pdf`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  if (!entries.length) return null;

  return (
    <section className="qr-sheet" aria-label={t("QR sheet")}>
      <div className="qr-sheet-head">
        <div>
          <b>{t("QR sheet")}</b>
          <small>{pageCount === 1 ? t("{count} QR codes on 1 page", { count: entries.length }) : t("{count} QR codes on {pages} pages", { count: entries.length, pages: pageCount })}</small>
        </div>
        <div className="qr-sheet-actions">
          <button type="button" className="button button-dark" disabled={drawing || !pages.length} onClick={print}>{t("Print")}</button>
          <button type="button" className="button" disabled={drawing || !pages.length} onClick={downloadPdf}>{t("Download PDF")}</button>
          <button type="button" className="text-button" onClick={onClear}>{t("Clear")}</button>
        </div>
      </div>
      <div className="qr-sheet-layouts" role="radiogroup" aria-label={t("QR codes on one page")}>
        <span>{t("QR codes on one page")}</span>
        {qrSheetLayouts.map((item) => (
          <button type="button" role="radio" aria-checked={perPage === item.perPage} className={perPage === item.perPage ? "active" : ""} key={item.perPage} onClick={() => choose(item.perPage)}>
            <i style={{ gridTemplateColumns: `repeat(${item.cols}, 1fr)` }} aria-hidden="true">{Array.from({ length: item.perPage }, (_, index) => <em key={index} />)}</i>
            {item.perPage}
          </button>
        ))}
      </div>
      <ul className="qr-sheet-chosen">
        {entries.map((entry) => (
          <li key={entry.id}>
            <span>{entry.kind === "gift" ? "♥" : "▦"} {entry.name} <small>#{entry.orderNumber}</small></span>
            <button type="button" aria-label={t("Take {name} off the sheet", { name: entry.name })} onClick={() => onRemove(entry.id)}>×</button>
          </li>
        ))}
      </ul>
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <div className="qr-sheet-preview" aria-busy={drawing}>
        {drawing && !pages.length ? <p>{t("Drawing the pages…")}</p> : pages.map((page, index) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={page} alt={t("Page {number}", { number: index + 1 })} key={index} />
        ))}
      </div>
      <div ref={qrHolder} className="gift-qr-hidden" aria-hidden="true">
        {entries.map((entry) => <QRCodeCanvas key={entry.id} data-qr={entry.id} value={entry.url} size={480} level="H" marginSize={0} bgColor="#ffffff" fgColor="#000000" imageSettings={{ ...qrLogo(480), src: TRANSPARENT }} />)}
      </div>
      <div ref={logoHolder} className="gift-qr-hidden" aria-hidden="true"><MesobMark /></div>
      {printing && createPortal(
        <div className="qr-sheet-print">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {pages.map((page, index) => <img src={page} alt="" key={index} />)}
        </div>,
        document.body,
      )}
    </section>
  );
}
