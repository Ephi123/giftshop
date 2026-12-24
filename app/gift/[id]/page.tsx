"use client";

import { FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { SubmitButton, readApiError } from "../../components/form";
import ThankYouReply from "../../components/ThankYouReply";
import DeliveryLocationCard from "../../components/DeliveryLocationCard";
import { FloatingPetals, GiftPhotos, MesobReveal, type RevealItem } from "../../components/GiftReveal";
import { celebrate } from "../../components/celebrate";
import { PreferenceToggles, usePreferences } from "../../components/Preferences";
import SongPlayer, { SongPhoto, type SongPlayerHandle } from "../../components/SongPlayer";
import { musicAudioUrl } from "../../lib/musicCards";
import SyncedLyrics from "../../components/SyncedLyrics";
import type { GiftReply } from "../../lib/shop";

type Stage = "on-the-way" | "delivered" | "waiting" | "open";

type GiftSummary = {
  id: string;
  stage: Stage;
  /** Typed the code we texted after the QR scan. */
  canOpen: boolean;
  /** Came from the "on its way" SMS link, so may confirm the location. */
  canConfirmLocation: boolean;
  /** Comes with a booked service: they get the flower and its QR card there. */
  forService?: boolean;
  /** Masked phone the opening code goes to (after delivery). */
  phoneHint?: string;
  recipient: string;
  senderName: string;
  unlockAt: string;
  opened: boolean;
};

type OpenedGift = GiftSummary & {
  senderImage: string | null;
  note: string;
  /** null when the gift carries only a song. */
  mediaType: "video" | "audio" | null;
  mediaName: string;
  mediaData: string;
  song?: { id: string; title: string; artist: string; lyrics: string; category: string; categoryAm: string; artistPhoto: string; audioVersion: number } | null;
  items?: RevealItem[];
  replies?: GiftReply[];
  /** Every opened message from the same sender to the same person, newest first (this one included). */
  fromSender?: { id: string; sentAt: string; mediaType: "video" | "audio" | null; hasSong: boolean; note: string }[];
  replyToken: string;
};

function isSummary(value: unknown): value is GiftSummary {
  return typeof value === "object" && value !== null && "stage" in value && "unlockAt" in value;
}

/** Amharic first, English under it: the recipient may read either. */
function Bi({ am, en, as: Tag = "p", className }: { am: string; en: string; as?: "p" | "h1" | "h2" | "span"; className?: string }) {
  return (
    <Tag className={`bilingual${className ? ` ${className}` : ""}`}>
      <span lang="am" className="bilingual-am">{am}</span>
      <span lang="en" className="bilingual-en">{en}</span>
    </Tag>
  );
}

function countdown(ms: number): { am: string; en: string } {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return { am: `${days} ቀን${hours ? ` ${hours} ሰዓት` : ""}`, en: `${days} day${days > 1 ? "s" : ""}${hours ? ` ${hours} h` : ""}` };
  if (hours) return { am: `${hours} ሰዓት ${mins} ደቂቃ`, en: `${hours} h ${mins} min` };
  return { am: `${mins} ደቂቃ`, en: `${mins} min` };
}

export default function GiftPage() {
  const params = useParams<{ id: string }>();
  const { t, lang } = usePreferences();
  const [summary, setSummary] = useState<GiftSummary | null>(null);
  const [gift, setGift] = useState<OpenedGift | null>(null);
  const [loadError, setLoadError] = useState("");
  const [revealing, setRevealing] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  // The opening code texted after the QR scan.
  const [codeSentTo, setCodeSentTo] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const [demoCode, setDemoCode] = useState("");
  const [sending, setSending] = useState(false);
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const songRef = useRef<SongPlayerHandle>(null);
  // Where the song is, so its lyrics can follow along.
  const [songClock, setSongClock] = useState({ time: 0, duration: 0, started: false });

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/gifts/${encodeURIComponent(params.id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "This gift link isn't valid."));
      const result: unknown = await response.json();
      if (!isSummary(result)) throw new Error("This gift link isn't valid.");
      setSummary(result);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "This gift link isn't valid.");
    }
  }, [params.id]);

  useEffect(() => { void load(); }, [load]);

  // Scanning the QR of a gift that was already opened plays the message straight away.
  const replayed = useRef(false);
  useEffect(() => {
    if (summary?.stage !== "open" || !summary.opened || gift || replayed.current) return;
    replayed.current = true;
    void submit("", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, gift]);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  // While waiting for the opening time, check again when it comes.
  useEffect(() => {
    if (summary?.stage !== "waiting" || now === null) return;
    const wait = new Date(summary.unlockAt).getTime() - now;
    if (wait > 0 && wait < 35_000) {
      const timer = window.setTimeout(() => void load(), wait + 500);
      return () => window.clearTimeout(timer);
    }
  }, [summary, now, load]);

  /** Sends the code (if typed) and opens the gift when it's ready. */
  async function submit(withCode: string, replay = false) {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/gifts/${encodeURIComponent(params.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withCode ? { code: withCode } : {}),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The gift could not be opened. Please try again."));
      const result: unknown = await response.json();
      if (!isSummary(result)) throw new Error("The gift could not be opened. Please try again.");
      setCode("");
      if (result.stage === "open" && "mediaData" in result) {
        setGift(result as OpenedGift);
        // The mesob opens only the first time; later scans go straight to the message.
        if (replay) revealDone();
        else setRevealing(true);
      }
      setSummary(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The gift could not be opened. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function textMeTheCode() {
    setError("");
    setSending(true);
    try {
      const response = await fetch(`/api/gifts/${encodeURIComponent(params.id)}/open-code`, { method: "POST" });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const wait = typeof result === "object" && result !== null && "wait" in result && typeof result.wait === "number" ? result.wait : 0;
        if (wait) setResendAt(Date.now() + wait * 1000);
        throw new Error(typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error : "We couldn't text the code. Please try again in a moment.");
      }
      const sent = result as { phoneHint?: string; resendAfter?: number; demoCode?: string };
      setCodeSentTo(sent.phoneHint || summary?.phoneHint || "");
      setResendAt(Date.now() + (sent.resendAfter || 45) * 1000);
      setDemoCode(sent.demoCode || "");
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn't text the code. Please try again in a moment.");
    } finally {
      setSending(false);
    }
  }

  function enterCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== 6) {
      setError("Enter the 6-digit code we texted you.");
      return;
    }
    void submit(code);
  }

  function revealDone() {
    setRevealing(false);
    // Start the message once the gift is out of the mesob; if the browser blocks
    // autoplay with sound, the controls are right there.
    window.setTimeout(() => {
      if (mediaRef.current) void mediaRef.current.play().catch(() => undefined);
      else songRef.current?.play();
    }, 300);
  }

  function messageEnded() {
    const rect = mediaRef.current?.getBoundingClientRect();
    celebrate({ heartsOnly: true, count: 36, x: rect ? rect.left + rect.width / 2 : undefined, y: rect ? rect.top + rect.height / 2 : undefined });
  }

  const sender = gift?.senderName || summary?.senderName || "";
  const recipient = summary?.recipient || "";
  const items = Array.isArray(gift?.items) ? gift!.items! : [];

  const resendIn = now !== null ? Math.max(0, Math.ceil((resendAt - now) / 1000)) : 0;
  const openCodeForm = (
    <form className="unlock-form gift-code-form" onSubmit={enterCode} noValidate>
      <Bi am={`📩 ኮዱን ወደ ${codeSentTo} ልከናል።`} en={`📩 We texted a 6-digit code to ${codeSentTo}.`} />
      {demoCode && <p className="demo-warning">{t("Test mode: your code is {code}. No SMS was sent.", { code: demoCode })}</p>}
      <label className="field-label">
        <Bi as="span" am="ባለ 6 አሃዝ ኮድ 🔑" en="6-digit code" />
        <input
          className="gift-code-input"
          value={code}
          onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(""); }}
          placeholder="••••••"
          autoComplete="one-time-code"
          inputMode="numeric"
          autoFocus
          aria-invalid={error ? true : undefined}
        />
      </label>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <SubmitButton busy={busy} busyLabel={t("Checking…")} arrow="🎁"><span lang="am">ስጦታዬን ልክፈት</span> · Open my gift</SubmitButton>
      <button type="button" className="text-button" disabled={sending || resendIn > 0} onClick={() => void textMeTheCode()}>
        {resendIn > 0 ? `ኮዱ አልደረሰም? በ${resendIn} ሰከንድ እንደገና ይላኩ · Resend in ${resendIn}s` : "ኮዱን እንደገና ላኩልኝ · Text me a new code"}
      </button>
    </form>
  );

  let body: ReactNode;
  if (gift) {
    const others = gift.fromSender ?? [];
    body = (
      <>
        {others.length > 1 && (
          <nav className="gift-from-all" aria-label={`All messages from ${sender}`}>
            <Bi as="span" className="gift-from-all-title" am={`ከ${sender} የተላኩ መልእክቶች በሙሉ · ${others.length}`} en={`All messages from ${sender} · ${others.length}`} />
            <div className="gift-from-all-list">
              {others.map((other) => (
                <a key={other.id} href={`/gift/${other.id}`} className={other.id === gift.id ? "current" : ""} aria-current={other.id === gift.id ? "page" : undefined}>
                  <span aria-hidden="true">{other.mediaType === "video" ? "🎬" : other.mediaType === "audio" ? "🎙" : other.hasSong ? "♪" : "✉"}</span>
                  <b>{new Date(other.sentAt).toLocaleDateString([], { dateStyle: "medium" })}</b>
                  {other.note && <small>{other.note}</small>}
                  {other.id === gift.id && <i>Now playing · አሁን</i>}
                </a>
              ))}
            </div>
          </nav>
        )}
        <div className="gift-from">
          {gift.senderImage
            ? <img className="gift-from-avatar" src={gift.senderImage} alt="" />
            : <span className="gift-from-avatar gift-from-initial" aria-hidden="true">{sender.charAt(0).toUpperCase() || "♥"}</span>}
          <Bi am={sender ? `ከ${sender} በፍቅር 💝` : "በፍቅር የተላከ 💝"} en={sender ? `From ${sender}, with love` : "Sent with love"} className="gift-from-name" />
        </div>
        <Bi as="h1" am={recipient ? `${recipient}፣ ይህ ስጦታ ለእርስዎ ነው 🎁` : "ይህ ስጦታ ለእርስዎ ነው 🎁"} en={recipient ? `${recipient}, this is for you` : "This is for you"} />
        <GiftPhotos items={items} />
        {gift.note && <p className="recipient-note">{gift.note}</p>}
        {gift.mediaType && gift.mediaData && (
          <div className="recipient-media-frame">
            {gift.mediaType === "video" ? (
              <video ref={mediaRef} className="recipient-media" src={gift.mediaData} controls playsInline onEnded={messageEnded} />
            ) : (
              <div className="recipient-audio-wrap">
                <span className="audio-wave" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} style={{ animationDelay: `${(index % 7) * 0.11}s` }} />)}</span>
                <audio ref={mediaRef} className="recipient-audio" src={gift.mediaData} controls onEnded={messageEnded} />
              </div>
            )}
          </div>
        )}
        {gift.song && (
          <section className="recipient-song" aria-label={gift.song.title}>
            <Bi as="span" className="recipient-song-label" am={sender ? `🎶 ${sender} ይህን ዘፈን ልከውልዎታል` : "🎶 ዘፈን ተልኮልዎታል"} en={sender ? `🎶 ${sender} sent you this song` : "🎶 A song for you"} />
            {gift.song.artistPhoto && <SongPhoto song={gift.song} className="recipient-song-photo" />}
            {gift.song.category && <Bi as="span" className="music-card-category" am={gift.song.categoryAm || gift.song.category} en={gift.song.category} />}
            <h2>{gift.song.title}</h2>
            {gift.song.artist && <p className="music-card-artist">{gift.song.artist}</p>}
            <SongPlayer
              ref={songRef}
              src={musicAudioUrl({ id: gift.song.id, audioVersion: gift.song.audioVersion })}
              title={gift.song.title}
              playLabel={t("Play")}
              pauseLabel={t("Pause")}
              preload="metadata"
              onEnded={gift.mediaType ? undefined : messageEnded}
              onTime={(time, duration) => setSongClock((clock) => ({
                time,
                duration: Number.isFinite(duration) ? duration : clock.duration,
                started: clock.started || time > 0,
              }))}
            />
            {gift.song.lyrics && (
              <div className="recipient-lyrics">
                <Bi as="span" className="recipient-lyrics-label" am="🎤 ግጥሙ ከዘፈኑ ጋር" en="Sing along" />
                <SyncedLyrics
                  lyrics={gift.song.lyrics}
                  time={songClock.time}
                  duration={songClock.duration}
                  started={songClock.started}
                  onSeek={(seconds) => songRef.current?.seek(seconds)}
                  seekLabel={t("Play from here")}
                />
              </div>
            )}
          </section>
        )}
        <span className="recipient-media-caption">{t("TAKE A MOMENT. THIS ONE'S FOR YOU.")}</span>
        <ThankYouReply
          giftId={params.id}
          token={gift.replyToken}
          senderName={sender || undefined}
          initialReplies={Array.isArray(gift.replies) ? gift.replies : []}
        />
      </>
    );
  } else if (loadError) {
    body = (
      <>
        <span className="recipient-emoji" aria-hidden="true">🔍</span>
        <Bi as="h1" am="ይህ የስጦታ ሊንክ አልተገኘም" en="We couldn't find this gift" />
        <Bi am="ሊንኩን ከኤስኤምኤስዎ እንደገና ይክፈቱ ወይም QR ኮዱን እንደገና ይቃኙ።" en="Open the link in your SMS again, or scan the QR code again." />
      </>
    );
  } else if (!summary) {
    body = <div className="recipient-loading"><span className="spinner spinner-dark" aria-hidden="true" /><Bi am="ስጦታዎን እያዘጋጀን ነው…" en="Getting your gift ready…" /></div>;
  } else if (summary.stage === "on-the-way" && summary.forService) {
    body = (
      <>
        <span className="recipient-emoji recipient-emoji-bounce" aria-hidden="true">💐</span>
        <Bi as="h1" am={recipient ? `ሰላም ${recipient}! ይህ በአገልግሎቱ ቦታ ይከፈታል` : "ይህ በአገልግሎቱ ቦታ ይከፈታል"} en={recipient ? `Hello ${recipient}! This opens at your service` : "This opens at your service"} />
        <Bi am="አገልግሎቱን ሲያገኙ ይህ ካርድ ያለበት አበባ ወይም ስጦታ ይሰጥዎታል። ያኔ QR ኮዱን እንደገና ይቃኙ።" en="When you get your service, they give you the flower or gift that carries this card. Scan its QR code again then." />
      </>
    );
  } else if (summary.stage === "on-the-way") {
    body = (
      <>
        <span className="recipient-emoji recipient-emoji-bounce" aria-hidden="true">🎁</span>
        <Bi as="h1" am={recipient ? `ሰላም ${recipient}! ስጦታ እየመጣልዎ ነው` : "ስጦታ እየመጣልዎ ነው!"} en={recipient ? `Hello ${recipient}! A gift is on its way to you` : "A gift is on its way to you!"} />
        {summary.canConfirmLocation ? (
          <>
            <Bi am={sender ? `💝 ከ${sender} በፍቅር የተላከ ስጦታ ነው።` : "💝 በፍቅር የተላከ ስጦታ ነው።"} en={sender ? `💝 ${sender} sent it with love.` : "💝 Someone sent it with love."} />
            <ol className="gift-journey" aria-label={t("What happens next")}>
              <li className="active"><span aria-hidden="true">📍</span><Bi as="span" am="የሚደርስበትን ቦታ ያረጋግጡ" en="Confirm where to bring it" /></li>
              <li><span aria-hidden="true">🚚</span><Bi as="span" am="አድራሻዎ ላይ እናደርሳለን" en="We bring it to you" /></li>
              <li><span aria-hidden="true">📱</span><Bi as="span" am="በእሽጉ ላይ ያለውን QR ኮድ ይቃኙ" en="Scan the QR code on the parcel" /></li>
              <li><span aria-hidden="true">📩</span><Bi as="span" am="የምንልክልዎትን ኮድ ያስገቡ" en="Type the code we text you" /></li>
              <li><span aria-hidden="true">🧺</span><Bi as="span" am="ስጦታዎ ከመሶቡ ይወጣል!" en="Your gift rises out of the mesob!" /></li>
            </ol>
          </>
        ) : (
          <>
            <Bi am="📍 የሚደርስበትን ቦታ ለማረጋገጥ በኤስኤምኤስ የላክንልዎትን ሊንክ ይክፈቱ።" en="📍 To confirm where we bring it, open the link we texted you." />
            <Bi className="recipient-hint" am="📱 ሲደርስዎ በእሽጉ ላይ ያለውን QR ኮድ ይቃኙ፤ ለመክፈት ኮድ እንልክልዎታለን።" en="📱 When it arrives, scan the QR code on the parcel and we'll text you a code to open it." />
          </>
        )}
      </>
    );
  } else if (summary.stage === "delivered") {
    body = (
      <>
        <span className="recipient-emoji recipient-emoji-bounce" aria-hidden="true">🎉</span>
        <Bi as="h1" am={recipient ? `${recipient}፣ ስጦታዎ ደርሷል!` : "ስጦታዎ ደርሷል!"} en={recipient ? `${recipient}, your gift has arrived!` : "Your gift has arrived!"} />
        {sender && <Bi am={`💝 ${sender} የግል መልዕክት ትተውልዎታል።`} en={`💝 ${sender} left you a private message.`} />}
        {codeSentTo ? openCodeForm : (
          <>
            <Bi am={`🔒 መልዕክቱ የግል ነው። ለመክፈት ወደ ${summary.phoneHint || "ስልክዎ"} ኮድ እንልካለን።`} en={`🔒 The message is private. To open it, we'll text a code to ${summary.phoneHint || "your phone"}.`} />
            {error && <p className="form-error" role="alert">{t(error)}</p>}
            <button type="button" className="button button-dark gift-open-button" onClick={() => void textMeTheCode()} disabled={sending || resendIn > 0}>
              {sending ? <span className="spinner" aria-hidden="true" /> : <span aria-hidden="true">📩</span>} <span lang="am">ኮዱን ላኩልኝ</span> · Text me the code
            </button>
          </>
        )}
      </>
    );
  } else if (summary.stage === "waiting") {
    const left = now !== null ? countdown(new Date(summary.unlockAt).getTime() - now) : null;
    const when = new Date(summary.unlockAt);
    body = (
      <>
        <span className="recipient-emoji" aria-hidden="true">⏳</span>
        <Bi as="h1" am="ትንሽ ይጠብቁ… ✨" en="Just a little longer… ✨" />
        <Bi am={sender ? `${sender} ስጦታው በዚህ ሰዓት እንዲከፈት መርጠዋል፦` : "ስጦታው በዚህ ሰዓት ይከፈታል፦"} en={sender ? `${sender} chose when it opens:` : "It opens on:"} />
        <div className="recipient-time-card">
          <b>{when.toLocaleString(lang === "am" ? "am-ET" : [], { dateStyle: "long", timeStyle: "short" })}</b>
          {left && <small>{lang === "am" ? `በ${left.am} ውስጥ` : `in ${left.en}`}</small>}
        </div>
        <Bi className="recipient-hint" am="ይህን ገጽ ክፍት ያድርጉ ወይም ቆይተው QR ኮዱን እንደገና ይቃኙ።" en="Keep this page open, or scan the QR code again later." />
      </>
    );
  } else {
    body = (
      <>
        <span className="recipient-emoji recipient-emoji-bounce" aria-hidden="true">🧺</span>
        <Bi as="h1" am={recipient ? `${recipient}፣ ስጦታዎ በመሶቡ ውስጥ ይጠብቅዎታል` : "ስጦታዎ በመሶቡ ውስጥ ይጠብቅዎታል"} en={recipient ? `${recipient}, your gift is waiting in the mesob` : "Your gift is waiting in the mesob"} />
        {sender && <Bi am={`💝 ከ${sender} በፍቅር`} en={`💝 From ${sender}, with love`} />}
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <button type="button" className="button button-dark gift-open-button" onClick={() => void submit("")} disabled={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : <span aria-hidden="true">🎁</span>} <span lang="am">ስጦታዬን ልክፈት</span> · Open my gift
        </button>
      </>
    );
  }

  return (
    <main className={`recipient-page${gift ? " unwrapped" : ""}${revealing ? " revealing" : ""}`}>
      {gift && revealing && (
        <MesobReveal senderName={sender} senderImage={gift.senderImage} item={items.find((item) => item.image)} onDone={revealDone} />
      )}
      {gift && <FloatingPetals />}
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/">
          <span className="brand-en">Mesob</span><span className="brand-am" lang="am">መሶብ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> {t("A PRIVATE LITTLE SURPRISE")}</span>
        <PreferenceToggles />
      </header>
      <section className="recipient-card" aria-live="polite">{body}</section>
      {summary?.stage === "on-the-way" && summary.canConfirmLocation && !gift && <DeliveryLocationCard giftId={params.id} />}
      <footer className="recipient-footer">
        <a href="/">Mesob · መሶብ</a>
        <span>{t("Made with a little extra love")} <b>♥</b></span>
        <span>{t("Private · opens only with the code texted to the recipient")}</span>
      </footer>
    </main>
  );
}
