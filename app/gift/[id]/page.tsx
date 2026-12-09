"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";

type GiftDetails = {
  id: string;
  recipient: string;
  note?: string;
  unlockAt: string;
  mediaType: "video" | "audio";
  mediaName: string;
};

type UnlockedGift = Pick<GiftDetails, "recipient" | "mediaType" | "mediaName"> & {
  note: string;
  mediaData: string;
};

export default function GiftPage() {
  const params = useParams<{ id: string }>();
  const { data: session, status } = useSession();
  const [gift, setGift] = useState<GiftDetails | null>(null);
  const [unlockedGift, setUnlockedGift] = useState<UnlockedGift | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [now, setNow] = useState<number | null>(null);
  const customer = session?.user?.id && session.user.phoneVerified && session.user.phone;
  const isAvailable = gift && now !== null ? now >= new Date(gift.unlockAt).getTime() : false;

  useEffect(() => {
    if (status === "loading") return;
    if (!customer) {
      setGift(null);
      setLoaded(true);
      return;
    }
    let active = true;
    setLoaded(false);
    void fetch(`/api/gifts/${encodeURIComponent(params.id)}`)
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) {
          const message = typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string" ? result.error : "This gift could not be loaded.";
          throw new Error(message);
        }
        if (typeof result !== "object" || result === null || !("unlockAt" in result) ||
            typeof result.unlockAt !== "string" || !("mediaType" in result) ||
            (result.mediaType !== "video" && result.mediaType !== "audio")) {
          throw new Error("The gift response was invalid.");
        }
        if (active) setGift(result as GiftDetails);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "This gift could not be loaded.");
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => { active = false; };
  }, [customer, params.id, status]);

  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const timer = window.setInterval(updateTime, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  async function unlockGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!gift) return;
    setError("");
    try {
      const response = await fetch(`/api/gifts/${encodeURIComponent(gift.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: code }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "That password doesn't match. Try again.";
        throw new Error(message);
      }
      if (typeof result !== "object" || result === null || !("mediaData" in result) ||
          typeof result.mediaData !== "string" || !("mediaType" in result) ||
          (result.mediaType !== "video" && result.mediaType !== "audio")) {
        throw new Error("The unlocked gift response was invalid.");
      }
      setUnlockedGift(result as UnlockedGift);
    } catch (unlockError) {
      setError(unlockError instanceof Error ? unlockError.message : "The gift could not be unlocked.");
    }
  }

  return (
    <main className="recipient-page">
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> A PRIVATE LITTLE SURPRISE</span>
      </header>
      <section className="recipient-card">
        {status === "loading" || !loaded ? (
          <p className="eyebrow">Opening your little surprise…</p>
        ) : !customer ? (
          <>
            <span className="recipient-mark"><GiftMark /></span>
            <p className="recipient-kicker">A LITTLE SOMETHING, JUST FOR YOU</p>
            <h1>A gift is waiting.<br /><em>Make it yours.</em></h1>
            <p>Sign in with a verified phone number that matches the gift recipient, then enter the password from your gift giver.</p>
            <a className="button button-dark recipient-account-button" href={`/account?return=/gift/${params.id}`}>
              Create account or sign in <span>↗</span>
            </a>
            <p className="recipient-demo-note">Your gift password and recipient phone are checked securely on Mesbo.</p>
          </>
        ) : !gift ? (
          <>
            <span className="recipient-mark recipient-mark-muted"><GiftMark /></span>
            <p className="recipient-kicker">YOUR LITTLE MOMENT</p>
            <h1>It&apos;s waiting<br /><em>somewhere else.</em></h1>
            <p>{error || "This gift link is invalid or belongs to a different recipient phone number."}</p>
            <a className="button button-dark" href="/">Back to Mesbo <span>↗</span></a>
          </>
        ) : unlockedGift ? (
          <>
            <span className="recipient-mark recipient-mark-open"><GiftMark /></span>
            <p className="recipient-kicker">A MESSAGE FROM SOMEONE WHO LOVES YOU</p>
            <h1>{unlockedGift.recipient ? `For ${unlockedGift.recipient},` : "A little message"}<br /><em>with love.</em></h1>
            {unlockedGift.note && <p className="recipient-note">{unlockedGift.note}</p>}
            {unlockedGift.mediaType === "video" ? (
              <video className="recipient-media" src={unlockedGift.mediaData} controls playsInline />
            ) : (
              <audio className="recipient-audio" src={unlockedGift.mediaData} controls />
            )}
            <span className="recipient-media-caption">TAKE A MOMENT. THIS ONE&apos;S FOR YOU.</span>
          </>
        ) : !isAvailable ? (
          <>
            <span className="recipient-mark recipient-mark-clock"><GiftMark /></span>
            <p className="recipient-kicker">THE WAIT IS PART OF THE MAGIC</p>
            <h1>Not quite<br /><em>time yet.</em></h1>
            <div className="recipient-time-card">
              <span>YOUR MESSAGE OPENS</span>
              <b>{new Date(gift.unlockAt).toLocaleString([], { dateStyle: "long", timeStyle: "short" })}</b>
            </div>
            <p className="recipient-hint">You&apos;re signed in as {session?.user?.name || "the recipient"}. Come back when the moment is right.</p>
          </>
        ) : (
          <>
            <span className="recipient-mark"><GiftMark /></span>
            <p className="recipient-kicker">YOUR ACCOUNT IS READY · ONE LAST LITTLE KEY</p>
            <h1>Just for<br /><em>you.</em></h1>
            <p>There&apos;s a message waiting. Enter the password your gift giver shared with you.</p>
            <form className="unlock-form" onSubmit={(event) => void unlockGift(event)}>
              <label className="field-label">Your password
                <input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" autoFocus required />
              </label>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="submit" className="button button-dark">Unlock your message <span>↗</span></button>
            </form>
            <p className="recipient-hint">Signed in as {session?.user?.name || "the recipient"} · Passwords are case-sensitive.</p>
          </>
        )}
        {error && (!gift || !customer) && <p className="form-error recipient-load-error" role="alert">{error}</p>}
      </section>
      <footer className="recipient-footer">
        <a href="/">Mesbo · መስቦ</a>
        <span>Made with a little extra love <b>♥</b></span>
        <span>Private · recipient account required</span>
      </footer>
    </main>
  );
}

function GiftMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M8 21h32v21H8zM5 14h38v9H5zM24 14v28M24 14H15a5 5 0 1 1 5-5c0 3 4 5 4 5Zm0 0h9a5 5 0 1 0-5-5c0 3-4 5-4 5Z" />
    </svg>
  );
}
