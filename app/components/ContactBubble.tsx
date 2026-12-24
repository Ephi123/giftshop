"use client";

import { useEffect, useRef, useState } from "react";
import type { Translate } from "../lib/i18n";
import type { Bilingual, FooterContent } from "../lib/siteFooter";
import { telHref } from "../lib/siteFooter";
import { usePreferences } from "./Preferences";

// A round "talk to us" button in the corner of the shop pages. It opens the ways to reach Mesob
// that Admin set in Admin → Footer (phone numbers, Telegram, WhatsApp), plus the Help chat.

export default function ContactBubble({ footer, translate }: { footer: FooterContent; translate?: Translate }) {
  const preferences = usePreferences();
  const t = translate ?? preferences.t;
  const { lang } = preferences;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pick = (text: Bilingual) => (lang === "am" && text.am.trim() ? text.am.trim() : text.en.trim());

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  const chats = footer.socials.filter((social) => social.kind === "telegram" || social.kind === "whatsapp");
  const phones = footer.phones.slice(0, 4);

  return (
    <div className={`contact-bubble${open ? " open" : ""}`} ref={box}>
      {open && (
        <div className="contact-bubble-menu" role="menu">
          <b>{t("Talk to us")}</b>
          <small>{t("We're happy to help you choose.")}</small>
          {chats.map((chat) => (
            <a key={chat.url} role="menuitem" href={chat.url} target="_blank" rel="noopener noreferrer" className={`contact-${chat.kind}`}>
              <span aria-hidden="true">{chat.kind === "telegram" ? "✈" : "✆"}</span> {chat.kind === "telegram" ? t("Chat on Telegram") : t("Chat on WhatsApp")}
            </a>
          ))}
          {phones.map((phone) => (
            <a key={phone.number} role="menuitem" href={telHref(phone.number)}>
              <span aria-hidden="true">☎</span> {pick(phone.label) ? `${pick(phone.label)}: ` : ""}{phone.number}
            </a>
          ))}
          <a role="menuitem" href="/support"><span aria-hidden="true">💬</span> {t("Message us here")}</a>
        </div>
      )}
      <button type="button" className="contact-bubble-button" aria-expanded={open} aria-label={open ? t("Close") : t("Talk to us")} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{open ? "×" : "💬"}</span>
      </button>
    </div>
  );
}
