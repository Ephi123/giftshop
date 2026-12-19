"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { usePreferences } from "../components/Preferences";
import { readApiError } from "../components/form";
import { tKey } from "../lib/i18n";
import { helperLimits, type HelperResult, type HelperTurn } from "../lib/supportHelper";

// The first step of a new message on the Help page: Google Gemini answers easy questions from
// Mesob's facts and the customer's recent orders. "Talk to the support team" is always there,
// and is offered first when Gemini says a person is needed.

type Turn = HelperTurn & { needsTeam: boolean; subject: string };

export default function SupportHelper({ onTeam }: { onTeam: (draft: { subject: string; message: string }) => void }) {
  const { t, lang } = usePreferences();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [helped, setHelped] = useState(false);
  const endRef = useRef<HTMLLIElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [turns, busy]);

  const last = turns[turns.length - 1];

  function toTeam() {
    const asked = turns.map((turn) => turn.question);
    if (question.trim()) asked.push(question.trim());
    onTeam({ subject: last?.subject || "", message: asked.join("\n\n") });
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    const text = question.replace(/\s+/g, " ").trim();
    setNotice("");
    setHelped(false);
    if (text.length < helperLimits.question.min) return setNotice(t("Write your question in a few words."));
    setBusy(true);
    try {
      const response = await fetch("/api/support/helper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, lang, history: turns.map(({ question: q, answer }) => ({ question: q, answer })) }),
      });
      if (!response.ok) throw new Error(await readApiError(response, tKey("The helper couldn't answer. Please try again.")));
      const result = await response.json() as HelperResult;
      if (!result.ai) return onTeam({ subject: "", message: text });
      if (result.busy) return setNotice(t("The helper is busy right now. Try again in a minute, or write to the support team."));
      setTurns((current) => [...current, { question: text, answer: result.answer, needsTeam: result.needsTeam, subject: result.subject }]);
      setQuestion("");
    } catch (cause) {
      setNotice(cause instanceof Error ? t(cause.message) : t("The helper couldn't answer. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="support-helper">
      <div className="support-helper-head">
        <h2>{t("Ask Mesob's helper")}</h2>
        <p className="support-note">{t("Quick answers about your orders, delivery, payment and gift messages. Want a person? Write to the support team any time.")}</p>
      </div>

      {turns.length > 0 && (
        <ol className="support-messages" aria-live="polite">
          {turns.map((turn, index) => (
            <li key={index} className="support-helper-turn">
              <div className="from-me">
                <span className="support-sender">{t("You")}</span>
                <p>{turn.question}</p>
              </div>
              <div className="from-support from-helper">
                <span className="support-sender">✦ {t("Mesob helper · AI")}</span>
                <p>{turn.answer}</p>
              </div>
            </li>
          ))}
          {busy && <li className="support-helper-turn"><div className="from-support from-helper"><p className="support-thinking">{t("Thinking…")}</p></div></li>}
          <li ref={endRef} aria-hidden="true" className="support-helper-end" />
        </ol>
      )}

      {last?.needsTeam ? (
        <div className="support-helper-handoff">
          <p>{t("This needs the support team. Your question goes with the message, so you don't have to write it again.")}</p>
          <button type="button" className="button button-dark" onClick={toTeam}>{t("Talk to the support team")} <span>↗</span></button>
        </div>
      ) : last && !busy ? (
        <div className="support-helper-feedback">
          {helped ? <p className="support-note">{t("Glad it helped! Ask anything else below.")}</p> : (
            <>
              <button type="button" className="support-helper-chip" onClick={() => setHelped(true)}>👍 {t("That answered it")}</button>
              <button type="button" className="support-helper-chip" onClick={toTeam}>{t("I still need help: talk to the support team")}</button>
            </>
          )}
        </div>
      ) : null}

      <form className="support-reply" onSubmit={(event) => void ask(event)} noValidate>
        <label className="visually-hidden" htmlFor="support-helper-question">{t("Your question")}</label>
        <textarea
          id="support-helper-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          maxLength={helperLimits.question.max}
          rows={3}
          placeholder={turns.length ? t("Ask something else…") : t("e.g. Where is my order? How much is delivery? Can I pay with telebirr?")}
        />
        {notice && <p className="form-error" role="alert">{notice}</p>}
        <div className="support-actions">
          <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Thinking…") : <>{t("Ask")} <span>✦</span></>}</button>
          <button type="button" className="text-button" onClick={toTeam}>{t("Talk to the support team instead")}</button>
        </div>
      </form>
      <p className="support-helper-privacy">{t("Answers by Google Gemini AI and can be wrong. Your question and your recent orders' status are sent to Google; nothing is saved.")}</p>
    </div>
  );
}
