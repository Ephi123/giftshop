"use client";

import { useState } from "react";
import { usePreferences } from "../components/Preferences";
import SongPlayer from "../components/SongPlayer";
import { musicAudioUrl } from "../lib/musicCards";
import type { OrderGift, ShopOrder } from "../lib/shop";
import MesobLoader from "../components/MesobLoader";

// The sender's gift messages: what their loved ones answered, and what they sent.
// The recording and the replies also show on each order in My orders.

/** The voice note, video or song the sender attached to a gift. */
export function GiftRecording({ gift }: { gift: OrderGift }) {
  const { t } = usePreferences();
  const src = `/api/account/gifts/${encodeURIComponent(gift.id)}/media`;
  return (
    <>
      {gift.mediaType === "video" && <video className="customer-gift-media" src={src} controls playsInline preload="metadata" />}
      {gift.mediaType === "audio" && <audio className="customer-gift-audio" src={src} controls preload="metadata" />}
      {gift.song && (
        <div className="customer-gift-song">
          <small>♪ {t("Song")}: <b>{gift.song.title}</b>{gift.song.artist ? ` · ${gift.song.artist}` : ""}</small>
          <SongPlayer src={musicAudioUrl(gift.song)} title={gift.song.title} playLabel={t("Play")} pauseLabel={t("Pause")} />
        </div>
      )}
    </>
  );
}

/** The recipient's thank-you messages for a gift. */
export function GiftReplies({ gift }: { gift: OrderGift }) {
  const { t, lang } = usePreferences();
  const [played, setPlayed] = useState<string[]>([]);
  if (!gift.replies?.length) return null;
  // The server has marked it as heard by now, so the number in the menu goes down.
  function markPlayed(id: string) {
    setPlayed((current) => current.includes(id) ? current : [...current, id]);
    window.dispatchEvent(new Event("mesbo:notifications-changed"));
  }
  return (
    <div className="gift-replies" aria-label={t("Thank-you messages from {name}", { name: gift.recipient })}>
      {gift.replies.map((reply) => {
        const src = `/api/gifts/${encodeURIComponent(gift.id)}/replies/${encodeURIComponent(reply.id)}/media`;
        // Loading a recording marks it as heard, so a new one waits for the play button.
        const preload = reply.seen ? "metadata" : "none";
        return (
          <article className="gift-reply" key={reply.id}>
            <header className="gift-reply-tag">
              <span className="gift-reply-avatar" aria-hidden="true">{gift.recipient.trim().charAt(0).toUpperCase() || "♥"}</span>
              <span>
                <b>{t("Thank you from {name}", { name: gift.recipient })}</b>
                <small>{reply.mediaType === "video" ? t("Video reply") : reply.mediaType === "audio" ? t("Voice reply") : t("Written reply")} · {new Date(reply.createdAt).toLocaleString(lang === "am" ? "am-ET" : [], { dateStyle: "medium", timeStyle: "short" })}</small>
              </span>
              {!reply.seen && !played.includes(reply.id) && <span className="gift-reply-new">{t("New")}</span>}
            </header>
            {reply.note && <p className="gift-reply-note">“{reply.note}”</p>}
            {reply.mediaType === "video" && <video className="customer-gift-media" src={src} controls playsInline preload={preload} onPlaying={reply.seen ? undefined : () => markPlayed(reply.id)} />}
            {reply.mediaType === "audio" && <audio className="customer-gift-audio" src={src} controls preload={preload} onPlaying={reply.seen ? undefined : () => markPlayed(reply.id)} />}
          </article>
        );
      })}
    </div>
  );
}

const lastActivity = (order: ShopOrder) =>
  Math.max(Date.parse(order.placedAt), ...(order.gift?.replies || []).map((reply) => Date.parse(reply.createdAt)));

/** Gift messages page: every gift sent with a message, newest reply first. */
export default function GiftMessages({ orders }: { orders: ShopOrder[] | null }) {
  const { t, lang } = usePreferences();
  if (!orders) return <MesobLoader label={t("Loading your gift messages…")} />;
  const withGift = orders
    .filter((order) => order.gift && order.paymentStatus !== "cancelled")
    .sort((a, b) => lastActivity(b) - lastActivity(a));
  const replies = withGift.flatMap((order) => order.gift?.replies || []);
  const total = replies.length;
  const fresh = replies.filter((reply) => !reply.seen).length;
  if (!withGift.length) {
    return (
      <section className="orders-empty">
        <span>♡</span>
        <h3>{t("No gift messages yet.")}</h3>
        <p>{t("Add a voice note, a video or a song to a gift. When they answer, you can listen here.")}</p>
        <a className="button button-dark" href="/#shop">{t("Find a gift")} <span>→</span></a>
      </section>
    );
  }
  return (
    <section className="account-content gift-message-list">
      <p className="gift-message-total">{total === 1 ? t("1 reply") : t("{count} replies", { count: total })}{fresh > 0 && <> · <b>{t("{count} new", { count: fresh })}</b></>}</p>
      {withGift.map((order) => {
        const gift = order.gift!;
        const name = gift.recipient.split(" ")[0];
        return (
          <article className="gift-message-card" key={order.id}>
            <header>
              <h2>{t("For {name}", { name: gift.recipient })}</h2>
              <small>{order.items.map((item) => t(item.name)).join(", ")} · {new Date(order.placedAt).toLocaleDateString(lang === "am" ? "am-ET" : [], { dateStyle: "medium" })}</small>
            </header>
            <div>
              <h3>{t("{name}'s reply", { name })}{gift.replies?.length ? ` (${gift.replies.length})` : ""}</h3>
              {gift.replies?.length
                ? <GiftReplies gift={gift} />
                : <p className="gift-message-waiting">{order.giftOpenedAt ? t("{name} opened your message. No reply yet.", { name }) : t("{name} hasn't opened your message yet.", { name })}</p>}
            </div>
            <div>
              <h3>{t("Your message")}</h3>
              {gift.note && <p className="customer-gift-note">{gift.note}</p>}
              <GiftRecording gift={gift} />
            </div>
            <a className="text-button" href={`/account/orders?order=${encodeURIComponent(order.id)}`}>{t("See the order")} <span>→</span></a>
          </article>
        );
      })}
    </section>
  );
}
