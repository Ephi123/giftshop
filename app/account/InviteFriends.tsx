"use client";

import { useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { usePreferences } from "../components/Preferences";
import { publicSiteUrl } from "../lib/giftLink";
import type { MyInvite } from "../lib/referrals";

// Account → Invite friends: the customer's own link and code, ways to share it, how many friends
// ordered with it, and the reward codes they earned.

export default function InviteFriends() {
  const { t } = usePreferences();
  const [invite, setInvite] = useState<MyInvite | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    void fetch("/api/account/invite", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, t("Your invite could not be loaded.")));
        setInvite((await response.json()) as MyInvite);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : t("Your invite could not be loaded.")));
  }, [t]);

  if (error) return <section className="account-content"><p className="form-error" role="alert">{error}</p></section>;
  if (!invite) return <section className="account-content"><p className="dates-loading">{t("Loading…")}</p></section>;
  if (!invite.active || !invite.code) {
    return <section className="account-content"><div className="orders-empty"><span>🎁</span><h3>{t("Invites are paused for now.")}</h3><p>{t("Come back soon: Mesob will open them again.")}</p></div></section>;
  }

  const link = `${publicSiteUrl(window.location.origin)}/?invite=${invite.code}`;
  const message = t("I send gifts with Mesob: you can add a video message too. Here's {percent}% off your first order:", { percent: invite.friendPercent });
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); window.setTimeout(() => setCopied(""), 2000); } catch { setCopied(""); }
  };
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: "Mesob", text: message, url: link }); } catch { /* closed */ }
    } else {
      void copy(`${message} ${link}`, "link");
    }
  };

  return (
    <section className="account-content invite-friends">
      <div className="invite-hero">
        <span className="invite-gift" aria-hidden="true">🎁</span>
        <h2>{t("Give {friend}%, get {reward}%", { friend: invite.friendPercent, reward: invite.rewardPercent })}</h2>
        <p>{t("Your friends get {friend}% off their first order. When their order is paid, you get {reward}% off your next one.", { friend: invite.friendPercent, reward: invite.rewardPercent })}</p>
      </div>

      <div className="invite-share">
        <label className="field-label">{t("Your invite link")}
          <span className="invite-copy-row">
            <input value={link} readOnly onFocus={(event) => event.target.select()} />
            <button type="button" className="button button-dark" onClick={() => void copy(link, "link")}>{copied === "link" ? t("Copied ✓") : t("Copy")}</button>
          </span>
        </label>
        <p className="invite-code">{t("Or they type your code at checkout:")} <button type="button" onClick={() => void copy(invite.code!, "code")}><b>{invite.code}</b> {copied === "code" ? "✓" : "⧉"}</button></p>
        <div className="invite-buttons">
          <a className="button button-outline" href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">✈ Telegram</a>
          <a className="button button-outline" href={`https://wa.me/?text=${encodeURIComponent(`${message} ${link}`)}`} target="_blank" rel="noopener noreferrer">✆ WhatsApp</a>
          <button type="button" className="button button-outline" onClick={() => void share()}>↗ {t("More ways to share")}</button>
        </div>
      </div>

      <ol className="invite-steps">
        <li><b>1</b><span>{t("Share your link with a friend.")}</span></li>
        <li><b>2</b><span>{t("They get {percent}% off their first gift.", { percent: invite.friendPercent })}</span></li>
        <li><b>3</b><span>{t("You get a {percent}% reward code for {days} days.", { percent: invite.rewardPercent, days: invite.rewardDays })}</span></li>
      </ol>

      <div className="invite-stats">
        <div><b>{invite.friends}</b><span>{invite.friends === 1 ? t("friend ordered") : t("friends ordered")}</span></div>
        <div><b>{invite.rewards.length}</b><span>{invite.rewards.length === 1 ? t("reward earned") : t("rewards earned")}</span></div>
      </div>

      {invite.rewards.length > 0 && (
        <div className="invite-rewards">
          <h3>{t("Your rewards")}</h3>
          <ul>
            {invite.rewards.map((reward) => (
              <li key={reward.code} className={reward.used || reward.expired ? "done" : ""}>
                <button type="button" disabled={reward.used || reward.expired} onClick={() => void copy(reward.code, reward.code)}><b>{reward.code}</b> {copied === reward.code ? "✓" : ""}</button>
                <span>{t("{percent}% off", { percent: reward.percent })}</span>
                <small>{reward.used ? t("Used") : reward.expired ? t("Ended") : reward.endsOn ? t("Until {date}", { date: reward.endsOn }) : ""}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
