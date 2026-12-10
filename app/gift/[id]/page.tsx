"use client";

import { FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { SubmitButton, readApiError } from "../../components/form";
import ThankYouReply from "../../components/ThankYouReply";
import DeliveryLocationCard from "../../components/DeliveryLocationCard";
import { FloatingPetals, GiftPhotos, MesobReveal, type RevealItem } from "../../components/GiftReveal";
import { celebrate } from "../../components/celebrate";
import { PreferenceToggles, usePreferences } from "../../components/Preferences";
import type { GiftReply } from "../../lib/shop";

type Stage = "on-the-way" | "delivered" | "waiting" | "open";

type GiftSummary = {
  id: string;
  stage: Stage;
  hasCode: boolean;
  recipient: string;
  senderName: string;
  unlockAt: string;
  opened: boolean;
};

type OpenedGift = GiftSummary & {
  senderImage: string | null;
  note: string;
  mediaType: "video" | "audio";
  mediaName: string;
  mediaData: string;
  items?: RevealItem[];
  replies?: GiftReply[];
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
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);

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

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 30_000);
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
  async function submit(withCode: string) {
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
        setRevealing(true);
      }
      setSummary(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The gift could not be opened. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function enterCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!code.trim()) {
      setError("Type the gift code from your SMS.");
      return;
    }
    void submit(code.trim());
  }

  function revealDone() {
    setRevealing(false);
    // Start the message once the gift is out of the mesob; if the browser blocks
    // autoplay with sound, the controls are right there.
    window.setTimeout(() => void mediaRef.current?.play().catch(() => undefined), 300);
  }

  function messageEnded() {
    const rect = mediaRef.current?.getBoundingClientRect();
    celebrate({ heartsOnly: true, count: 36, x: rect ? rect.left + rect.width / 2 : undefined, y: rect ? rect.top + rect.height / 2 : undefined });
  }

  const sender = gift?.senderName || summary?.senderName || "";
  const recipient = summary?.recipient || "";
  const items = Array.isArray(gift?.items) ? gift!.items! : [];

  const codeForm = (label: { am: string; en: string }) => (
    <form className="unlock-form gift-code-form" onSubmit={enterCode} noValidate>
      <label className="field-label">
        <Bi as="span" am={label.am} en={label.en} />
        <input
          className="gift-code-input"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^0-9A-Z-]/g, "").slice(0, 9))}
          placeholder="ABCD-EFGH"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          aria-invalid={error ? true : undefined}
        />
      </label>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <SubmitButton busy={busy} busyLabel={t("Checking…")} arrow="→"><span lang="am">ቀጣይ</span> · Continue</SubmitButton>
    </form>
  );

  let body: ReactNode;
  if (gift) {
    body = (
      <>
        <div className="gift-from">
          {gift.senderImage
            ? <img className="gift-from-avatar" src={gift.senderImage} alt="" />
            : <span className="gift-from-avatar gift-from-initial" aria-hidden="true">{sender.charAt(0).toUpperCase() || "♥"}</span>}
          <Bi am={sender ? `ከ${sender} በፍቅር 💝` : "በፍቅር የተላከ 💝"} en={sender ? `From ${sender}, with love` : "Sent with love"} className="gift-from-name" />
        </div>
        <Bi as="h1" am={recipient ? `${recipient}፣ ይህ ስጦታ ለእርስዎ ነው 🎁` : "ይህ ስጦታ ለእርስዎ ነው 🎁"} en={recipient ? `${recipient}, this is for you` : "This is for you"} />
        <GiftPhotos items={items} />
        {gift.note && <p className="recipient-note">{gift.note}</p>}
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
        <a className="button button-outline recipient-account-button" href="/scan">{t("Type my gift code")}</a>
      </>
    );
  } else if (!summary) {
    body = <div className="recipient-loading"><span className="spinner spinner-dark" aria-hidden="true" /><Bi am="ስጦታዎን እያዘጋጀን ነው…" en="Getting your gift ready…" /></div>;
  } else if (summary.stage === "on-the-way") {
    body = (
      <>
        <span className="recipient-emoji recipient-emoji-bounce" aria-hidden="true">🎁</span>
        <Bi as="h1" am={recipient ? `ሰላም ${recipient}! ስጦታ እየመጣልዎ ነው` : "ስጦታ እየመጣልዎ ነው!"} en={recipient ? `Hello ${recipient}! A gift is on its way to you` : "A gift is on its way to you!"} />
        {summary.hasCode ? (
          <>
            <Bi am={sender ? `💝 ከ${sender} በፍቅር የተላከ ስጦታ ነው።` : "💝 በፍቅር የተላከ ስጦታ ነው።"} en={sender ? `💝 ${sender} sent it with love.` : "💝 Someone sent it with love."} />
            <ol className="gift-journey" aria-label={t("What happens next")}>
              <li className="active"><span aria-hidden="true">📍</span><Bi as="span" am="የሚደርስበትን ቦታ ያረጋግጡ" en="Confirm where to bring it" /></li>
              <li><span aria-hidden="true">🚚</span><Bi as="span" am="አድራሻዎ ላይ እናደርሳለን" en="We bring it to you" /></li>
              <li><span aria-hidden="true">📱</span><Bi as="span" am="በእሽጉ ላይ ያለውን QR ኮድ ይቃኙ" en="Scan the QR code on the parcel" /></li>
              <li><span aria-hidden="true">🧺</span><Bi as="span" am="ስጦታዎ ከመሶቡ ይወጣል!" en="Your gift rises out of the mesob!" /></li>
            </ol>
          </>
        ) : (
          codeForm({ am: "ኤስኤምኤስ ደርሶዎታል? የስጦታ ኮዱን ያስገቡ 🔑", en: "Got our SMS? Type the gift code to confirm the location" })
        )}
      </>
    );
  } else if (summary.stage === "delivered") {
    body = (
      <>
        <span className="recipient-emoji recipient-emoji-bounce" aria-hidden="true">🎉</span>
        <Bi as="h1" am={recipient ? `${recipient}፣ ስጦታዎ ደርሷል!` : "ስጦታዎ ደርሷል!"} en={recipient ? `${recipient}, your gift has arrived!` : "Your gift has arrived!"} />
        <Bi am="ለመክፈት በኤስኤምኤስ የደረሰዎትን የስጦታ ኮድ ያስገቡ።" en="Type the gift code from your SMS to open it." />
        {codeForm({ am: "የስጦታ ኮድ 🔑", en: "Gift code" })}
        <Bi className="recipient-hint" am="ኤስኤምኤስ አልደረሰዎትም? ኮዱ ከስጦታው ጋር ባለው ካርድ ላይ ነው።" en="No SMS? The code is on the card that came with your gift." />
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
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> {t("A PRIVATE LITTLE SURPRISE")}</span>
        <PreferenceToggles />
      </header>
      <section className="recipient-card" aria-live="polite">{body}</section>
      {summary?.stage === "on-the-way" && summary.hasCode && !gift && <DeliveryLocationCard giftId={params.id} />}
      <footer className="recipient-footer">
        <a href="/">Mesbo · መስቦ</a>
        <span>{t("Made with a little extra love")} <b>♥</b></span>
        <span>{t("Private · only for the person with the gift code")}</span>
      </footer>
    </main>
  );
}
