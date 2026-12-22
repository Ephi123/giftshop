"use client";

import { useSession } from "next-auth/react";
import { useEffect, useRef, useState } from "react";
import { publicSiteUrl } from "../lib/giftLink";
import { sharePath, sharePicturePath, shareTargets, type ShareKind } from "../lib/share";
import { usePreferences } from "./Preferences";

type Shared = { kind: ShareKind; id: string; name: string; price: string; color?: string };

const Arrow = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
  </svg>
);

const marks: Record<(typeof shareTargets)[number]["name"], React.ReactNode> = {
  Telegram: <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M21.5 3.5 2.8 10.8c-1 .4-1 1.700.1 2l4.600 1.500 1.800 5.500c.3.8 1.300 1 1.900.4l2.600-2.500 4.700 3.500c.7.5 1.700.1 1.900-.8l3-15.300c.2-1-.8-1.900-1.900-1.600zM9.600 14.200l8.300-6.700-6.700 7.700-.3 3z" /></svg>,
  WhatsApp: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M3.500 20.500l1.300-4.600a8.800 8.800 0 1 1 3.300 3.300z" /><path d="M9 8.200c-.6 3 3.600 7.200 6.800 6.800l.6-1.800-2-1.100-1 .9c-1-.4-1.900-1.300-2.300-2.300l.9-1-1.100-2z" fill="currentColor" stroke="none" /></svg>,
  Facebook: <b>f</b>,
  X: <b>𝕏</b>,
  LinkedIn: <b>in</b>,
  Email: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.500 7l8.500 6 8.500-6" /></svg>,
};

/** Share a product or service: its link and picture, on any social network. */
export default function ShareButton({ compact = false, ...shared }: Shared & {
  /** A small round button, for cards. */
  compact?: boolean;
}) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={compact ? "share-round" : "button button-outline share-open"} aria-haspopup="dialog" onClick={() => setOpen(true)}
        aria-label={t("Share {name}", { name: shared.name })}><Arrow />{!compact && <span>{t("Share")}</span>}</button>
      {open && <ShareDialog {...shared} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ kind, id, name, price, color, onClose }: Shared & { onClose: () => void }) {
  const { t } = usePreferences();
  const dialog = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [noPicture, setNoPicture] = useState(false);
  const [notice, setNotice] = useState("");
  const picture = sharePicturePath(kind, id, color);
  // An approved dealer's links carry their code, so orders from them count for the dealer.
  const { status } = useSession();
  const [dealerCode, setDealerCode] = useState("");
  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    fetch("/api/dealer", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((me: { status?: string; code?: string } | null) => { if (active && me?.status === "approved" && me.code) setDealerCode(me.code); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [status]);
  const path = sharePath(kind, id, color);
  const link = `${publicSiteUrl(window.location.origin)}${path}${dealerCode ? `${path.includes("?") ? "&" : "?"}ref=${dealerCode}` : ""}`;
  const text = `${name} · ${price} · Mesob`;

  useEffect(() => { dialog.current?.showModal(); }, []);

  // Loaded before it is asked for: phones only open their share menu straight after a tap.
  useEffect(() => {
    let active = true;
    fetch(picture)
      .then(async (response) => {
        const blob = await response.blob();
        if (!response.ok || !blob.type.startsWith("image/")) throw new Error();
        const extension = blob.type === "image/jpeg" ? "jpg" : blob.type.slice(6).replace(/\W.*$/, "");
        if (active) setFile(new File([blob], `mesob-${id.slice(0, 8)}.${extension}`, { type: blob.type }));
      })
      .catch(() => undefined); // The links still work.
    return () => { active = false; };
  }, [picture, id]);

  const canShareFile = Boolean(file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] }));
  const canShare = typeof navigator.share === "function";

  async function phoneShare() {
    try {
      await navigator.share(canShareFile && file ? { files: [file], title: name, text: `${text}\n${link}` } : { title: name, text, url: link });
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setNotice(t("Your phone couldn't open its share menu. Choose one below."));
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNotice(t("The link is copied."));
    } catch {
      window.prompt(t("Copy this link"), link);
    }
  }

  function savePicture() {
    if (!file) return;
    const address = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = address;
    anchor.download = file.name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(address), 10_000);
  }

  return (
    <dialog ref={dialog} className="share-dialog" aria-label={t("Share {name}", { name })} onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="share-body">
        <header><h2>{t("Share")}</h2><button type="button" className="share-close" aria-label={t("Close")} onClick={() => dialog.current?.close()}>×</button></header>
        <div className="share-preview">
          {!noPicture && <img src={picture} alt={name} onError={() => setNoPicture(true)} />}
          <p><b>{name}</b><span>{price}</span></p>
        </div>
        {canShare && <button type="button" className="button button-dark" onClick={() => void phoneShare()}>{canShareFile ? t("Share the picture and link…") : t("Share with an app on your phone…")}</button>}
        <ul className="share-targets">
          {shareTargets.map((target) => (
            <li key={target.name}>
              <a href={target.link(link, text)} target="_blank" rel="noreferrer" data-network={target.name} onClick={(event) => {
                // Inside Telegram, its own chooser opens without leaving the shop.
                const telegram = target.name === "Telegram" && document.documentElement.dataset.telegram ? window.Telegram?.WebApp?.openTelegramLink : undefined;
                if (!telegram) return;
                event.preventDefault();
                window.Telegram?.WebApp?.openTelegramLink?.(target.link(link, text));
              }}>
                <i>{marks[target.name]}</i><span>{target.name === "Email" ? t("Email") : target.name}</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="share-link"><input readOnly value={link} aria-label={t("Link")} onFocus={(event) => event.target.select()} /><button type="button" className="button button-outline" onClick={() => void copy()}>{t("Copy the link")}</button></div>
        {file && <button type="button" className="text-button" onClick={savePicture}>↓ {t("Save the picture")}</button>}
        <small>{t("For Instagram or TikTok, save the picture, post it, and paste the link.")}</small>
        {dealerCode && <p className="share-dealer">✦ {t("This is your dealer link: orders from it count for you.")}</p>}
        {notice && <p className="share-notice" role="status">{notice}</p>}
      </div>
    </dialog>
  );
}
