"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { signIn, signOut, useSession } from "next-auth/react";
import { FieldError, FieldHint, SubmitButton, readApiError, useFormValidation } from "../../components/form";
import ThankYouReply from "../../components/ThankYouReply";
import DeliveryLocationCard from "../../components/DeliveryLocationCard";
import { FloatingPetals, GiftPhotos, GiftUnwrap, type RevealItem } from "../../components/GiftReveal";
import { celebrate } from "../../components/celebrate";
import { PreferenceToggles, usePreferences } from "../../components/Preferences";
import type { Translate } from "../../lib/i18n";
import type { GiftReply } from "../../lib/shop";
import { validateGiftPasswordEntry, validateGiftReopen, validateOtp, validatePhoneSignup } from "../../lib/validation";

type GiftDetails = {
  id: string;
  recipient: string;
  note?: string;
  unlockAt: string;
  mediaType: "video" | "audio";
  mediaName: string;
  senderName?: string;
};

type UnlockedGift = Pick<GiftDetails, "recipient" | "mediaType" | "mediaName" | "senderName"> & {
  note: string;
  mediaData: string;
  replyToken?: string;
  replies?: GiftReply[];
  items?: RevealItem[];
};

function countdown(ms: number, t: Translate): string {
  if (ms <= 0) return t("now");
  const minutes = Math.ceil(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return `${days === 1 ? t("1 day") : t("{count} days", { count: days })}${hours ? ` ${hours} ${t("h")}` : ""}`;
  if (hours) return `${hours} ${t("h")} ${mins} ${t("min")}`;
  return `${mins} ${t("min")}`;
}

export default function GiftPage() {
  const params = useParams<{ id: string }>();
  const { t, lang } = usePreferences();
  const { data: session, status, update } = useSession();
  const [gift, setGift] = useState<GiftDetails | null>(null);
  const [unlockedGift, setUnlockedGift] = useState<UnlockedGift | null>(null);
  // The unwrapping animation plays each time the message is opened.
  const [revealing, setRevealing] = useState(false);
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // Inline phone verification for recipients who don't have an account yet.
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [demoCode, setDemoCode] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // Returning recipients: phone number + gift password, no text code.
  const [alreadyOpened, setAlreadyOpened] = useState(false);
  const [useCodeInstead, setUseCodeInstead] = useState(false);
  const [reopenPhone, setReopenPhone] = useState("");
  const [reopenPassword, setReopenPassword] = useState("");
  const reopenForm = useFormValidation({ phone: reopenPhone, password: reopenPassword }, validateGiftReopen);

  useEffect(() => {
    let active = true;
    void fetch(`/api/gifts/${encodeURIComponent(params.id)}/access`, { cache: "no-store" })
      .then((response) => response.json())
      .then((result: unknown) => {
        if (active && typeof result === "object" && result !== null && "opened" in result) {
          setAlreadyOpened(result.opened === true);
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [params.id]);
  const signupForm = useFormValidation({ name, phone }, validatePhoneSignup);
  const codeForm = useFormValidation({ code }, (values) => ({ code: validateOtp(values.code) }));
  const unlockForm = useFormValidation({ password }, (values) => ({ password: validateGiftPasswordEntry(values.password) }));

  const signedIn = Boolean(session?.user?.id);
  const verifiedRecipient = Boolean(session?.user?.id && session.user.phoneVerified && session.user.phone);
  const isAvailable = gift && now !== null ? now >= new Date(gift.unlockAt).getTime() : false;

  useEffect(() => {
    if (status === "loading") return;
    if (!verifiedRecipient) {
      setGift(null);
      setLoaded(true);
      return;
    }
    let active = true;
    setLoaded(false);
    setError("");
    void fetch(`/api/gifts/${encodeURIComponent(params.id)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, "This gift could not be loaded."));
        const result: unknown = await response.json();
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
  }, [verifiedRecipient, params.id, status, reloadKey]);

  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const timer = window.setInterval(updateTime, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!signupForm.check(event)) return;
    setBusy(true);
    try {
      const response = await fetch("/api/phone/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone: phone.trim(), purpose: "signup" }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "We couldn't send a verification code."));
      const result = await response.json() as { demoCode?: string };
      setDemoCode(result.demoCode || "");
      setCodeSent(true);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "We couldn't send a verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!codeForm.check(event)) return;
    setBusy(true);
    try {
      const result = await signIn("phone-otp", { phone, code: code.trim(), name, redirect: false });
      if (result?.error) throw new Error("That code is invalid or expired. Request a new code and try again.");
      await update();
      setCodeSent(false);
      setCode("");
      setDemoCode("");
      setReloadKey((key) => key + 1);
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "We couldn't verify that code.");
    } finally {
      setBusy(false);
    }
  }

  async function reopenGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!reopenForm.check(event)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/gifts/${encodeURIComponent(params.id)}/access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: reopenPhone.trim(), password: reopenPassword }),
      });
      if (!response.ok) {
        const message = await readApiError(response, "That phone number and password don't match this gift.");
        if (response.status === 403 && message.includes("text code")) setUseCodeInstead(true);
        throw new Error(message);
      }
      const result: unknown = await response.json();
      if (typeof result !== "object" || result === null || !("mediaData" in result) || typeof result.mediaData !== "string") {
        throw new Error("The message response was invalid.");
      }
      setUnlockedGift(result as UnlockedGift);
      setRevealing(true);
      setReopenPassword("");
    } catch (reopenError) {
      setError(reopenError instanceof Error ? reopenError.message : "The message couldn't be opened.");
    } finally {
      setBusy(false);
    }
  }

  async function switchNumber() {
    await signOut({ redirect: false });
    await update();
    setGift(null);
    setError("");
    setLoaded(true);
  }

  async function unlockGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!gift) return;
    setError("");
    if (!unlockForm.check(event)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/gifts/${encodeURIComponent(gift.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "That password doesn't match. Try again."));
      const result: unknown = await response.json();
      if (typeof result !== "object" || result === null || !("mediaData" in result) ||
          typeof result.mediaData !== "string" || !("mediaType" in result) ||
          (result.mediaType !== "video" && result.mediaType !== "audio")) {
        throw new Error("The unlocked gift response was invalid.");
      }
      setUnlockedGift(result as UnlockedGift);
      setRevealing(true);
      setPassword("");
    } catch (unlockError) {
      setError(unlockError instanceof Error ? unlockError.message : "The gift could not be unlocked.");
    } finally {
      setBusy(false);
    }
  }

  const sender = unlockedGift?.senderName || gift?.senderName;
  const giftItems = Array.isArray(unlockedGift?.items) ? unlockedGift!.items! : [];

  function revealDone() {
    setRevealing(false);
    // Start the message once the gift is unwrapped; if the browser blocks
    // autoplay with sound, the controls are right there.
    window.setTimeout(() => void mediaRef.current?.play().catch(() => undefined), 250);
  }

  function messageEnded() {
    const rect = mediaRef.current?.getBoundingClientRect();
    celebrate({ heartsOnly: true, count: 36, x: rect ? rect.left + rect.width / 2 : undefined, y: rect ? rect.top + rect.height / 2 : undefined });
  }

  return (
    <main className={`recipient-page${unlockedGift ? " unwrapped" : ""}${revealing ? " revealing" : ""}`}>
      {unlockedGift && revealing && (
        <GiftUnwrap senderName={sender} item={giftItems.find((item) => item.image)} onDone={revealDone} />
      )}
      {unlockedGift && <FloatingPetals />}
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> {t("A PRIVATE LITTLE SURPRISE")}</span>
        <PreferenceToggles />
      </header>
      {/* Confirming the delivery spot is why most people open the SMS link, so it comes first. */}
      {verifiedRecipient && gift && !unlockedGift && <DeliveryLocationCard giftId={params.id} />}
      <section className="recipient-card" aria-live="polite">
        {unlockedGift ? (
          <>
            <span className="recipient-mark recipient-mark-open"><GiftMark /></span>
            <p className="recipient-kicker">{sender ? t("A MESSAGE FROM {name}", { name: sender.toUpperCase() }) : t("A MESSAGE FROM SOMEONE WHO LOVES YOU")}</p>
            <h1>{unlockedGift.recipient ? t("For {name},", { name: unlockedGift.recipient }) : t("A little message")}<br /><em>{t("with love.")}</em></h1>
            <GiftPhotos items={giftItems} />
            {unlockedGift.note && <p className="recipient-note">{unlockedGift.note}</p>}
            <div className="recipient-media-frame">
              {unlockedGift.mediaType === "video" ? (
                <video ref={mediaRef} className="recipient-media" src={unlockedGift.mediaData} controls playsInline onEnded={messageEnded} />
              ) : (
                <div className="recipient-audio-wrap">
                  <span className="audio-wave" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} style={{ animationDelay: `${(index % 7) * 0.11}s` }} />)}</span>
                  <audio ref={mediaRef} className="recipient-audio" src={unlockedGift.mediaData} controls onEnded={messageEnded} />
                </div>
              )}
            </div>
            <span className="recipient-media-caption">{t("TAKE A MOMENT. THIS ONE'S FOR YOU.")}</span>
            <p className="recipient-hint">{t("Watch it again any time: scan the QR code and enter your phone number and password.")}</p>
            {unlockedGift.replyToken && (
              <ThankYouReply
                giftId={params.id}
                token={unlockedGift.replyToken}
                senderName={unlockedGift.senderName}
                initialReplies={Array.isArray(unlockedGift.replies) ? unlockedGift.replies : []}
              />
            )}
          </>
        ) : status === "loading" || !loaded ? (
          <div className="recipient-loading"><span className="spinner spinner-dark" aria-hidden="true" /><p className="eyebrow">{t("Opening your little surprise…")}</p></div>
        ) : !signedIn && alreadyOpened && !useCodeInstead ? (
          <>
            <span className="recipient-mark recipient-mark-open"><GiftMark /></span>
            <p className="recipient-kicker">{t("WELCOME BACK")}</p>
            <h1>{t("Your message")}<br /><em>{t("is still here.")}</em></h1>
            <p>{t("Enter your phone number and the gift password to play it again.")}</p>
            <form className="unlock-form" onSubmit={(event) => void reopenGift(event)} noValidate>
              <label className="field-label">{t("Your phone number")}
                <input type="tel" inputMode="tel" value={reopenPhone} onChange={(event) => setReopenPhone(event.target.value)} autoComplete="tel" placeholder="0912 345 678" {...reopenForm.field("phone", "reopen")} />
                <FieldError idPrefix="reopen" name="phone" message={reopenForm.errors.phone} />
              </label>
              <label className="field-label">{t("Gift password")}
                <span className="password-input">
                  <input type={showPassword ? "text" : "password"} value={reopenPassword} onChange={(event) => setReopenPassword(event.target.value)} autoComplete="off" {...reopenForm.field("password", "reopen")} />
                  <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? t("Hide password") : t("Show password")}>{showPassword ? t("Hide") : t("Show")}</button>
                </span>
                <FieldError idPrefix="reopen" name="password" message={reopenForm.errors.password} />
              </label>
              {error && <p className="form-error" role="alert">{t(error)}</p>}
              <SubmitButton busy={busy} busyLabel={t("Opening…")} arrow="↗">{t("Play my message")}</SubmitButton>
              <button type="button" className="text-button" onClick={() => { setError(""); setUseCodeInstead(true); }}>{t("Verify with a text code instead")}</button>
            </form>
          </>
        ) : signedIn && !verifiedRecipient ? (
          <>
            <span className="recipient-mark"><GiftMark /></span>
            <p className="recipient-kicker">{t("ONE QUICK STEP")}</p>
            <h1>{t("Confirm your")}<br /><em>{t("phone number.")}</em></h1>
            <p>{t("Your account needs a verified phone number that matches the one the gift was sent to.")}</p>
            <a className="button button-dark recipient-account-button" href={`/account?return=/gift/${params.id}`}>{t("Verify my phone")} <span>↗</span></a>
          </>
        ) : !verifiedRecipient ? (
          <>
            <span className="recipient-mark"><GiftMark /></span>
            <p className="recipient-kicker">{t("A LITTLE SOMETHING, JUST FOR YOU")}</p>
            <h1>{t("A message is waiting.")}<br /><em>{t("Let's check it's you.")}</em></h1>
            {!codeSent ? (
              <>
                <p>{t("Enter the phone number the gift was delivered to. We'll text you a 6-digit code.")}</p>
                <form className="unlock-form" onSubmit={(event) => void sendCode(event)} noValidate>
                  <label className="field-label">{t("Your name")}
                    <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={70} {...signupForm.field("name", "recipient")} />
                    <FieldError idPrefix="recipient" name="name" message={signupForm.errors.name} />
                  </label>
                  <label className="field-label">{t("Your phone number")}
                    <input type="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" placeholder="0912 345 678" {...signupForm.field("phone", "recipient")} />
                    <FieldError idPrefix="recipient" name="phone" message={signupForm.errors.phone} />
                  </label>
                  {error && <p className="form-error" role="alert">{t(error)}</p>}
                  <SubmitButton busy={busy} busyLabel={t("Sending code…")}>{t("Text me a code")}</SubmitButton>
                </form>
                <p className="recipient-hint">{t("Already have a Mesbo account?")} <a href={`/account?return=/gift/${params.id}`}>{t("Sign in")}</a></p>
              </>
            ) : (
              <>
                <p>{demoCode
                  ? t("Test mode: your code is {code}. No SMS was sent.", { code: demoCode })
                  : t("We texted a 6-digit code to {phone}. It expires in 10 minutes.", { phone })}</p>
                <form className="unlock-form" onSubmit={(event) => void verifyCode(event)} noValidate>
                  <label className="field-label">{t("Verification code")}
                    <input className="otp-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••" autoFocus {...codeForm.field("code", "recipient")} />
                    <FieldError idPrefix="recipient" name="code" message={codeForm.errors.code} />
                  </label>
                  {error && <p className="form-error" role="alert">{t(error)}</p>}
                  <SubmitButton busy={busy} busyLabel={t("Checking…")}>{t("Confirm")}</SubmitButton>
                  <button type="button" className="text-button" onClick={() => { setCodeSent(false); setCode(""); setError(""); }}>{t("Change phone number")}</button>
                </form>
              </>
            )}
          </>
        ) : !gift ? (
          <>
            <span className="recipient-mark recipient-mark-muted"><GiftMark /></span>
            <p className="recipient-kicker">{t("YOUR LITTLE MOMENT")}</p>
            <h1>{t("It's waiting")}<br /><em>{t("somewhere else.")}</em></h1>
            <p>{t(error || "This gift was sent to a different phone number.")} {t("You're signed in with {phone}.", { phone: session?.user?.phone || "" })}</p>
            <div className="recipient-actions">
              <button type="button" className="button button-dark" onClick={() => void switchNumber()}>{t("Use another number")} <span>↗</span></button>
              <a className="button button-outline" href="/">{t("Back to Mesbo")}</a>
            </div>
          </>
        ) : !isAvailable ? (
          <>
            <span className="recipient-mark recipient-mark-clock"><GiftMark /></span>
            <p className="recipient-kicker">{t("THE WAIT IS PART OF THE MAGIC")}</p>
            <h1>{t("Not quite")}<br /><em>{t("time yet.")}</em></h1>
            <div className="recipient-time-card">
              <span>{sender ? t("{name}'S MESSAGE OPENS", { name: sender.toUpperCase() }) : t("YOUR MESSAGE OPENS")}</span>
              <b>{new Date(gift.unlockAt).toLocaleString(lang === "am" ? "am-ET" : [], { dateStyle: "long", timeStyle: "short" })}</b>
              {now !== null && <small>{t("in {time}", { time: countdown(new Date(gift.unlockAt).getTime() - now, t) })}</small>}
            </div>
            <p className="recipient-hint">{t("Keep this page open or scan the QR again later.")}</p>
          </>
        ) : (
          <>
            <span className="recipient-mark"><GiftMark /></span>
            <p className="recipient-kicker">{t("ONE LAST LITTLE KEY")}</p>
            <h1>{t("Just for")}<br /><em>{t("you.")}</em></h1>
            <p>{sender ? (gift.mediaType === "video" ? t("{name} left you a video message.", { name: sender }) : t("{name} left you a voice message.", { name: sender })) : t("There's a message waiting.")} {t("Enter the password they shared with you.")}</p>
            <form className="unlock-form" onSubmit={(event) => void unlockGift(event)} noValidate>
              <label className="field-label">{t("Gift password")}
                <span className="password-input">
                  <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="off" autoFocus {...unlockForm.field("password", "unlock")} />
                  <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? t("Hide password") : t("Show password")}>{showPassword ? t("Hide") : t("Show")}</button>
                </span>
                {unlockForm.errors.password
                  ? <FieldError idPrefix="unlock" name="password" message={unlockForm.errors.password} />
                  : <FieldHint>{t("Passwords are case-sensitive. 5 tries per hour.")}</FieldHint>}
              </label>
              {error && <p className="form-error" role="alert">{t(error)}</p>}
              <SubmitButton busy={busy} busyLabel={t("Unlocking…")} arrow="↗">{t("Unlock your message")}</SubmitButton>
            </form>
          </>
        )}
      </section>
      {verifiedRecipient && gift && unlockedGift && !revealing && <DeliveryLocationCard giftId={params.id} />}
      <footer className="recipient-footer">
        <a href="/">Mesbo · መስቦ</a>
        <span>{t("Made with a little extra love")} <b>♥</b></span>
        <span>{t("Private · only for the recipient's phone")}</span>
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
