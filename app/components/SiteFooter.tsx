"use client";

import { type ReactNode, useEffect, useState } from "react";
import { usePreferences } from "./Preferences";
import ContactBubble from "./ContactBubble";
import type { Translate } from "../lib/i18n";
import { type Bilingual, defaultFooter, type FooterContent, mapHref, socialIcons, socialNames, telHref } from "../lib/siteFooter";

// The footer under the shop pages: contact numbers, emails, locations and links set in
// Admin → Footer. content: a draft to show (the admin's preview); otherwise the saved footer.
// translate: the home page's, so an event look can still change the built-in words.

let cached: FooterContent | null = null;

export default function SiteFooter({ content, extra, translate }: { content?: FooterContent; extra?: ReactNode; translate?: Translate }) {
  // The corner "talk to us" button comes with the footer on the shop pages (not in Admin's preview).
  const preferences = usePreferences();
  const { lang } = preferences;
  const t = translate ?? preferences.t;
  // The Amharic given in Admin, else the English (translated when it's one of the built-in lines).
  const pick = (text: Bilingual) => (lang === "am" && text.am.trim() ? text.am.trim() : text.en.trim() ? t(text.en.trim()) : "");
  const [saved, setSaved] = useState<FooterContent>(cached ?? defaultFooter);

  useEffect(() => {
    if (content || cached) return;
    let active = true;
    void fetch("/api/site-footer")
      .then(async (response) => (response.ok ? ((await response.json()) as FooterContent) : null))
      .then((footer) => { if (footer && active) { cached = footer; setSaved(footer); } })
      .catch(() => undefined);
    return () => { active = false; };
  }, [content]);

  const footer = content ?? saved;
  const tagline = pick(footer.tagline);
  const about = pick(footer.about);
  const copyright = pick(footer.copyright);
  const hasColumns = footer.phones.length > 0 || footer.emails.length > 0 || footer.locations.length > 0 || footer.links.length > 0;

  return (
    <footer className={`site-footer${hasColumns || about || footer.socials.length ? " site-footer-full" : ""}`}>
      <div className="footer-main">
        <div className="footer-brand">
          <a className="wordmark" href="/">
            <span className="brand-en">Mesob</span><span className="brand-am" lang="am">መሶብ</span>
          </a>
          {tagline && <span className="footer-tagline">{tagline}</span>}
          {about && <p className="footer-about">{about}</p>}
          {footer.socials.length > 0 && (
            <div className="footer-socials">
              {footer.socials.map((social, index) => (
                <a key={index} href={social.url} target="_blank" rel="noopener noreferrer" aria-label={socialNames[social.kind]} title={socialNames[social.kind]}>
                  <span aria-hidden="true">{socialIcons[social.kind]}</span>
                </a>
              ))}
            </div>
          )}
        </div>
        {footer.phones.length > 0 && (
          <div className="footer-column">
            <h3>{t("Call us")}</h3>
            <ul>
              {footer.phones.map((phone, index) => (
                <li key={index}>
                  {pick(phone.label) && <small>{pick(phone.label)}</small>}
                  <a href={telHref(phone.number)}>☎ {phone.number}</a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {footer.emails.length > 0 && (
          <div className="footer-column">
            <h3>{t("Email us")}</h3>
            <ul>{footer.emails.map((email) => <li key={email}><a href={`mailto:${email}`}>✉ {email}</a></li>)}</ul>
          </div>
        )}
        {footer.locations.length > 0 && (
          <div className="footer-column footer-locations">
            <h3>{footer.locations.length > 1 ? t("Our places") : t("Visit us")}</h3>
            <ul>
              {footer.locations.map((location, index) => (
                <li key={index}>
                  {pick(location.name) && <b>{pick(location.name)}</b>}
                  {pick(location.address) && <span>{pick(location.address)}</span>}
                  {pick(location.hours) && <small>🕑 {pick(location.hours)}</small>}
                  <a href={mapHref(location)} target="_blank" rel="noopener noreferrer">📍 {t("Open the map")}</a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {footer.links.length > 0 && (
          <div className="footer-column">
            <h3>{t("Useful links")}</h3>
            <ul>
              {footer.links.map((link, index) => (
                <li key={index}>
                  <a href={link.url} {...(link.url.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>{pick(link.label)}</a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {!content && <ContactBubble footer={footer} translate={t} />}
      <div className="footer-bottom">
        <span>{copyright} © {new Date().getFullYear()}</span>
        {extra}
      </div>
    </footer>
  );
}
