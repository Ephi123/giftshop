"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "../components/Preferences";
import SongPlayer from "../components/SongPlayer";
import { musicAudioUrl } from "../lib/musicCards";
import type { ReceivedGift } from "../lib/server/receivedGifts";

// Gift messages → Sent to you: every gift sent to this phone number, from everyone, newest first.
// A message plays here once its gift was opened with its QR; until then it says how to open it.

export default function ReceivedGifts() {
  const { t, lang } = usePreferences();
  const [gifts, setGifts] = useState<ReceivedGift[] | null>(null);
  const [phoneNeeded, setPhoneNeeded] = useState(false);

  useEffect(() => {
    void fetch("/api/account/received-gifts", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<{ gifts: ReceivedGift[]; phoneNeeded?: boolean }> : null))
      .then((result) => { setGifts(result?.gifts ?? []); setPhoneNeeded(Boolean(result?.phoneNeeded)); })
      .catch(() => setGifts([]));
  }, []);

  if (!gifts) return null;
  if (phoneNeeded) {
    return (
      <section className="received-gifts" aria-label={t("Sent to you")}>
        <h2>{t("Sent to you")}</h2>
        <p className="received-empty">{t("Verify your phone number to see every gift message sent to you, from everyone, in one place.")} <a href="/account/security">{t("Verify my phone")}</a></p>
      </section>
    );
  }
  if (!gifts.length) return null;
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "am" ? "am-ET" : [], { dateStyle: "medium" });
  const senders = new Set(gifts.map((gift) => gift.sender)).size;

  return (
    <section className="received-gifts" aria-label={t("Sent to you")}>
      <h2>{t("Sent to you")} <small>{gifts.length === 1 ? t("1 gift") : t("{count} gifts from {senders} people", { count: gifts.length, senders })}</small></h2>
      <div className="received-list">
        {gifts.map((gift) => (
          <article className="received-gift" key={gift.id}>
            <header>
              {gift.senderImage
                ? <img src={gift.senderImage} alt="" />
                : <span className="gift-reply-avatar" aria-hidden="true">{gift.sender.charAt(0).toUpperCase()}</span>}
              <span><b>{t("From {name}", { name: gift.sender })}</b><small>{date(gift.sentAt)}</small></span>
            </header>
            {gift.stage === "open" ? (
              <>
                {gift.note && <p className="gift-reply-note">“{gift.note}”</p>}
                {gift.mediaType === "video" && <video className="customer-gift-media" src={`/api/account/received-gifts/${gift.id}/media`} controls playsInline preload="metadata" />}
                {gift.mediaType === "audio" && <audio className="customer-gift-audio" src={`/api/account/received-gifts/${gift.id}/media`} controls preload="metadata" />}
                {gift.song && (
                  <div className="customer-gift-song">
                    <small>♪ {t("Song")}: <b>{gift.song.title}</b>{gift.song.artist ? ` · ${gift.song.artist}` : ""}</small>
                    <SongPlayer src={musicAudioUrl(gift.song)} title={gift.song.title} playLabel={t("Play")} pauseLabel={t("Pause")} />
                  </div>
                )}
                <a className="text-button" href={`/gift/${gift.id}`}>{t("Open the gift page")} ↗</a>
              </>
            ) : (
              <p className="received-locked">
                {gift.stage === "on-the-way" ? `🎁 ${t("On its way to you. Its message opens when it arrives.")}`
                  : gift.stage === "waiting" ? `⏳ ${t("Opens on {date}.", { date: date(gift.unlockAt) })}`
                  : <>🔒 {t("Scan the QR code on the parcel to open it the first time. After that it plays here too.")} <a href={`/gift/${gift.id}`}>{t("Open it")}</a></>}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
