"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { CharacterCount, FieldError, SubmitButton, readApiError } from "./form";
import MessageRecorder from "./MessageRecorder";
import { usePreferences } from "./Preferences";
import type { GiftReply } from "../lib/shop";
import { limits, validateGiftReply } from "../lib/validation";

type Mode = "text" | "voice";

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Shown under an opened gift: the recipient writes a thank-you, or records one
 * with their voice (up to 5 minutes). The sender sees it on their order and gets a text.
 */
export default function ThankYouReply({
  giftId,
  token,
  senderName,
  initialReplies,
}: {
  giftId: string;
  token: string;
  senderName?: string;
  initialReplies: GiftReply[];
}) {
  const { t, lang } = usePreferences();
  const [replies, setReplies] = useState<GiftReply[]>(initialReplies);
  const [mode, setMode] = useState<Mode>("text");
  const [file, setFile] = useState<File | null>(null);
  const [dataUrl, setDataUrl] = useState("");
  const [preview, setPreview] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [expired, setExpired] = useState(false);
  const [composing, setComposing] = useState(initialReplies.length === 0);
  const sender = senderName || t("them");
  const canSendMore = replies.length < limits.giftRepliesPerGift;

  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function acceptFile(next: File | null) {
    setError("");
    setSent(false);
    setFile(null);
    setDataUrl("");
    if (!next) return;
    const problem = validateGiftReply({ note: "", media: { type: next.type, size: next.size } }).media;
    if (problem) {
      setError(problem);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setFile(next);
        setDataUrl(reader.result);
      } else {
        setError("We couldn't read that recording. Please try again.");
      }
    };
    reader.onerror = () => setError("We couldn't read that recording. Please try again.");
    reader.readAsDataURL(next);
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] || null;
    event.target.value = "";
    acceptFile(next);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    if (next === "text") acceptFile(null);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const media = mode === "voice" && file ? { type: file.type, size: file.size } : null;
    if (mode === "voice" && !file) {
      setError("Record your voice first, or choose a recording.");
      return;
    }
    const errors = validateGiftReply({ note, media });
    if (errors.media || errors.note) {
      setError(errors.media || errors.note || "");
      return;
    }
    if (mode === "voice" && !dataUrl) {
      setError("Your recording is still loading. Try again in a moment.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/gifts/${encodeURIComponent(giftId)}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          note: note.trim(),
          ...(mode === "voice" && file ? { mediaName: file.name, mediaData: dataUrl } : {}),
        }),
      });
      if (!response.ok) {
        if (response.status === 401) setExpired(true);
        throw new Error(await readApiError(response, "Your thank-you couldn't be sent. Please try again."));
      }
      const result = await response.json() as { replies?: GiftReply[] };
      if (Array.isArray(result.replies)) setReplies(result.replies);
      setFile(null);
      setDataUrl("");
      setNote("");
      setSent(true);
      setComposing(false);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Your thank-you couldn't be sent.");
    } finally {
      setBusy(false);
    }
  }

  const mediaUrl = (reply: GiftReply) =>
    `/api/gifts/${encodeURIComponent(giftId)}/replies/${encodeURIComponent(reply.id)}/media?token=${encodeURIComponent(token)}`;

  return (
    <section className="thank-you" aria-labelledby="thank-you-title">
      <span className="thank-you-divider" aria-hidden="true">♥</span>
      {sent && (
        <p className="thank-you-sent" role="status">
          <b>{t("Sent with love.")}</b> {senderName ? t("{name} will see your thank-you on their order and get a text.", { name: senderName }) : t("They'll see your thank-you on their order and get a text.")}
        </p>
      )}

      {replies.length > 0 && (
        <div className="thank-you-list">
          <p className="recipient-kicker">{replies.length > 1 ? t("YOUR THANK-YOUS TO {name}", { name: sender.toUpperCase() }) : t("YOUR THANK-YOU TO {name}", { name: sender.toUpperCase() })}</p>
          {replies.map((reply) => (
            <article className="gift-reply" key={reply.id}>
              <header className="gift-reply-tag">
                <span className="gift-reply-avatar" aria-hidden="true">{reply.mediaType ? "🎙️" : "✍️"}</span>
                <span>
                  <b>{reply.mediaType === "video" ? t("Video thank-you") : reply.mediaType === "audio" ? t("Voice thank-you") : t("Written thank-you")}</b>
                  <small>{t("Sent {date}", { date: new Date(reply.createdAt).toLocaleString(lang === "am" ? "am-ET" : [], { dateStyle: "medium", timeStyle: "short" }) })}{reply.seen ? ` · ${senderName ? t("{name} saw it", { name: senderName }) : t("They saw it")}` : ""}</small>
                </span>
              </header>
              {reply.note && <p className="gift-reply-note">“{reply.note}”</p>}
              {reply.mediaType === "video" && <video className="recipient-media" src={mediaUrl(reply)} controls playsInline preload="metadata" />}
              {reply.mediaType === "audio" && <audio className="recipient-audio" src={mediaUrl(reply)} controls preload="metadata" />}
            </article>
          ))}
        </div>
      )}

      {canSendMore && !composing && (
        <button type="button" className="button button-outline thank-you-open" onClick={() => { setComposing(true); setSent(false); }}>
          {replies.length ? t("Send another thank-you") : t("Say thank you to {name}", { name: sender })} <span>♥</span>
        </button>
      )}

      {canSendMore && composing && (
        <form className="thank-you-form" onSubmit={(event) => void send(event)} noValidate>
          <p className="recipient-kicker" id="thank-you-title">{senderName ? t("SAY THANK YOU TO {name}", { name: senderName.toUpperCase() }) : t("SAY THANK YOU")}</p>
          <h2>{t("Send a little")}<br /><em>{t("love back.")}</em></h2>
          <p className="thank-you-intro">{t("Write a few words, or say it with your voice (up to 5 minutes).")} {senderName ? t("{name} will see it with your gift.", { name: senderName }) : t("They will see it with your gift.")}</p>

          <div className="thank-you-modes" role="tablist" aria-label={t("How do you want to say thank you?")}>
            <button type="button" role="tab" aria-selected={mode === "text"} className={mode === "text" ? "active" : ""} onClick={() => switchMode("text")}>
              <span aria-hidden="true">✍️</span> {t("Write")}
            </button>
            <button type="button" role="tab" aria-selected={mode === "voice"} className={mode === "voice" ? "active" : ""} onClick={() => switchMode("voice")}>
              <span aria-hidden="true">🎙️</span> {t("Voice")}
            </button>
          </div>

          {mode === "voice" && (
            <div className={`media-picker${error && !file ? " invalid" : ""}`}>
              {!file && (
                <div className="recorder-row">
                  <MessageRecorder
                    kind="audio"
                    onRecorded={acceptFile}
                    disabled={busy}
                    label={t("Record my voice")}
                    maxSeconds={limits.giftReplyMaxSeconds}
                    maxBytes={limits.giftReplyMediaBytes}
                    audioBitsPerSecond={32_000}
                  />
                </div>
              )}
              <label className="upload-field">
                <input type="file" accept="audio/*" onChange={handleFileChange} disabled={busy} />
                <span className="upload-icon">↑</span>
                <span>
                  <b>{file ? file.name : t("Choose a voice recording")}</b>
                  <small>{file ? `${t("Audio")} · ${formatBytes(file.size)}` : t("Up to 5 minutes")}</small>
                </span>
                <span className="upload-action">{file ? t("Change") : t("Browse")}</span>
              </label>
              {preview && file && (
                <div className="media-preview">
                  <audio src={preview} controls preload="metadata" />
                  <button type="button" className="text-button" onClick={() => acceptFile(null)}>{t("Remove and try again")}</button>
                </div>
              )}
            </div>
          )}

          <label className="field-label">
            {mode === "text" ? t("Your message") : <>{t("A few words")} <span>{t("OPTIONAL")}</span></>}
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={mode === "text" ? 5 : 2}
              maxLength={limits.giftReplyNote.max}
              placeholder={senderName ? t("Thank you, {name}…", { name: senderName }) : t("Thank you, I loved it…")}
            />
            <CharacterCount value={note} max={limits.giftReplyNote.max} />
          </label>
          {error && (expired ? <p className="form-error" role="alert">{t(error)}</p> : <FieldError idPrefix="thanks" name="media" message={error} />)}
          <SubmitButton busy={busy} busyLabel={t("Sending…")} arrow="♥" disabled={expired}>{t("Send my thank-you")}</SubmitButton>
          {replies.length > 0 && <button type="button" className="text-button" onClick={() => setComposing(false)}>{t("Cancel")}</button>}
        </form>
      )}
    </section>
  );
}
