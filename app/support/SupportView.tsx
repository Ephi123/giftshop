"use client";

import { useSession } from "next-auth/react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import MesobLoader from "../components/MesobLoader";
import { usePreferences } from "../components/Preferences";
import SiteHeader from "../components/SiteHeader";
import SupportHelper from "./SupportHelper";
import { readApiError } from "../components/form";
import { showMoment } from "../lib/ethiopianCalendar";
import { tKey } from "../lib/i18n";
import { supportLimits, type SupportConversation, type SupportConversationDetail } from "../lib/support";

// /support: write to Mesob and read the answers. The support team answers in Admin → Support;
// each answer also comes as a notification (and by email and Telegram).

type OrderChoice = { id: string; orderNumber: string; placedAt?: string };
const REFRESH_MS = 15_000;

export default function SupportView() {
  const { t, lang, calendar } = usePreferences();
  const { data: session, status } = useSession();
  const [conversations, setConversations] = useState<SupportConversation[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [writingNew, setWritingNew] = useState(false);
  const [error, setError] = useState("");

  const loadList = useCallback(async () => {
    const response = await fetch("/api/support", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, tKey("Your messages could not be loaded.")));
    const list = await response.json() as SupportConversation[];
    setConversations(list);
    return list;
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    const asked = new URLSearchParams(window.location.search).get("c");
    loadList()
      .then((list) => {
        if (asked && list.some((item) => item.id === asked)) setOpenId(asked);
        else if (!list.length) setWritingNew(true);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Your messages could not be loaded."));
  }, [status, loadList]);

  function open(id: string | null) {
    setWritingNew(false);
    setOpenId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("c", id);
    else url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  }

  const when = (moment: string) => showMoment(moment, lang, calendar, { short: true });

  return (
    <main className="portal-shell support-page">
      <SiteHeader active="help" />
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("We're here to help")}</p>
        <h1>{t("Help and support")}</h1>
        <p>{t("Write to the Mesob team about an order, a payment, a gift or anything else. We answer here, and you get a notification when we do.")}</p>
      </section>

      {status === "loading" ? <div className="orders-empty"><MesobLoader /></div> : status !== "authenticated" || !session ? (
        <div className="orders-empty">
          <span>💬</span>
          <h3>{t("Sign in to write to us")}</h3>
          <p>{t("So we can answer you and see your orders, sign in or create an account first.")}</p>
          <a className="button button-dark" href="/account?return=/support">{t("Sign in")} <span>↗</span></a>
        </div>
      ) : error ? <p className="portal-error" role="alert">{t(error)}</p> : conversations === null ? (
        <div className="orders-empty"><MesobLoader /></div>
      ) : (
        <section className={`support-layout${openId || writingNew ? " support-open" : ""}`}>
          <aside className="support-list" aria-label={t("Your conversations")}>
            <button type="button" className="button button-dark support-new-button" onClick={() => { open(null); setWritingNew(true); }}>
              {t("New message")} <span>+</span>
            </button>
            {conversations.length === 0 ? <p className="support-empty">{t("No conversations yet.")}</p> : (
              <ul>
                {conversations.map((item) => (
                  <li key={item.id}>
                    <button type="button" className={`support-list-item${item.id === openId ? " selected" : ""}`} onClick={() => open(item.id)} aria-current={item.id === openId}>
                      <span className="support-list-top">
                        <b>{item.subject}</b>
                        {item.unread && <span className="support-dot" aria-label={t("New answer")} />}
                      </span>
                      <small>{item.lastMessage}</small>
                      <span className="support-list-meta">
                        <span className={`support-pill support-${item.status === "closed" ? "closed" : item.waitingOn}`}>
                          {item.status === "closed" ? t("Closed") : item.waitingOn === "customer" ? t("Answered") : t("Waiting for Mesob")}
                        </span>
                        <time dateTime={item.updatedAt}>{when(item.updatedAt)}</time>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div className="support-pane">
            {writingNew ? (
              <NewConversation
                onCancel={conversations.length ? () => setWritingNew(false) : undefined}
                onSent={(id) => { void loadList(); open(id); }}
              />
            ) : openId ? (
              <Conversation key={openId} id={openId} onChange={() => void loadList()} onBack={() => open(null)} />
            ) : (
              <div className="support-placeholder"><span aria-hidden="true">💬</span><p>{t("Choose a conversation, or write a new message.")}</p></div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}

function NewConversation({ onSent, onCancel }: { onSent: (id: string) => void; onCancel?: () => void }) {
  const { t } = usePreferences();
  // First Gemini's helper (when it's on); the form to the support team after that, or at once.
  const [step, setStep] = useState<"checking" | "helper" | "team">("checking");
  const [fromHelper, setFromHelper] = useState(false);
  const [helperOn, setHelperOn] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [orderId, setOrderId] = useState("");
  const [orders, setOrders] = useState<OrderChoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/support/helper", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { ai: false }))
      .then((value: { ai?: boolean }) => { setHelperOn(Boolean(value.ai)); setStep((current) => (current === "checking" ? (value.ai ? "helper" : "team") : current)); })
      .catch(() => setStep("team"));
  }, []);

  useEffect(() => {
    // Only customers have orders; for others this list stays empty.
    fetch("/api/orders", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((value: unknown) => { if (Array.isArray(value)) setOrders((value as OrderChoice[]).slice(0, 20)); })
      .catch(() => undefined);
  }, []);

  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (subject.trim().length < supportLimits.subject.min) return setError(t("Say in a few words what it is about."));
    if (!message.trim()) return setError(t("Write your message."));
    setBusy(true);
    try {
      const response = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, message, ...(orderId ? { orderId } : {}) }),
      });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Your message could not be sent. Please try again.")));
      onSent((await response.json() as { id: string }).id);
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("Your message could not be sent. Please try again."));
      setBusy(false);
    }
  }

  if (step === "checking") return <div className="support-placeholder"><MesobLoader /></div>;
  if (step === "helper") {
    return (
      <>
        <SupportHelper onTeam={(draft) => {
          setSubject(draft.subject.slice(0, supportLimits.subject.max));
          setMessage(draft.message.slice(0, supportLimits.message.max));
          setFromHelper(Boolean(draft.message));
          const named = orders.find((order) => `${draft.subject} ${draft.message}`.toUpperCase().includes(order.orderNumber.toUpperCase()));
          if (named) setOrderId(named.id);
          setStep("team");
        }} />
        {onCancel && <div className="support-actions"><button type="button" className="text-button" onClick={onCancel}>{t("Cancel")}</button></div>}
      </>
    );
  }

  return (
    <form className="support-new" onSubmit={(event) => void send(event)} noValidate>
      <h2>{t("Write to Mesob")}</h2>
      <p className="support-note">{fromHelper ? t("We put in what you asked the helper. Change anything you like, then send it to the support team.") : t("A person from the support team will answer here.")}</p>
      <label className="field-label">{t("What is it about?")}
        <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={supportLimits.subject.max} placeholder={t("e.g. My order hasn't arrived")} />
      </label>
      {orders.length > 0 && (
        <label className="field-label">{t("Which order?")} <span>{t("OPTIONAL")}</span>
          <select value={orderId} onChange={(event) => setOrderId(event.target.value)}>
            <option value="">{t("Not about an order")}</option>
            {orders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber}</option>)}
          </select>
        </label>
      )}
      <label className="field-label">{t("Your message")}
        <textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={supportLimits.message.max} rows={6} placeholder={t("Tell us what happened and how we can help.")} />
        <small className="character-count">{message.length}/{supportLimits.message.max}</small>
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="support-actions">
        <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Sending…") : <>{t("Send")} <span>↗</span></>}</button>
        {helperOn && <button type="button" className="text-button" onClick={() => setStep("helper")}>← {t("Back to the helper")}</button>}
        {onCancel && <button type="button" className="text-button" onClick={onCancel}>{t("Cancel")}</button>}
      </div>
    </form>
  );
}

function Conversation({ id, onChange, onBack }: { id: string; onChange: () => void; onBack: () => void }) {
  const { t, lang, calendar } = usePreferences();
  const [conversation, setConversation] = useState<SupportConversationDetail | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef(0);

  const load = useCallback(async () => {
    const response = await fetch(`/api/support/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, tKey("This conversation wasn't found.")));
    setConversation(await response.json() as SupportConversationDetail);
  }, [id]);

  useEffect(() => {
    let active = true;
    load().then(onChange).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "This conversation wasn't found."); });
    // New answers show while the page is open.
    const timer = window.setInterval(() => { if (!document.hidden) void load().catch(() => undefined); }, REFRESH_MS);
    return () => { active = false; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    const count = conversation?.messages.length ?? 0;
    if (count > seen.current) end.current?.scrollIntoView({ block: "nearest", behavior: seen.current ? "smooth" : "instant" });
    seen.current = count;
  }, [conversation]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!reply.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/${encodeURIComponent(id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: reply }) });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Your message could not be sent. Please try again.")));
      setReply("");
      await load();
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your message could not be sent. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "closed" }) });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Something went wrong. Please try again.")));
      await load();
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!conversation) return error ? <p className="portal-error" role="alert">{t(error)}</p> : <MesobLoader />;
  const closed = conversation.status === "closed";
  return (
    <section className="support-conversation" aria-label={conversation.subject}>
      <header className="support-conversation-head">
        <button type="button" className="text-button support-back" onClick={onBack}>← {t("All conversations")}</button>
        <h2>{conversation.subject}</h2>
        <p>
          {conversation.order && <a href={`/account/orders?order=${encodeURIComponent(conversation.order.id)}`}>{t("Order {number}", { number: conversation.order.number })}</a>}
          <span className={`support-pill support-${closed ? "closed" : conversation.waitingOn}`}>
            {closed ? t("Closed") : conversation.waitingOn === "customer" ? t("Answered") : t("Waiting for Mesob")}
          </span>
        </p>
      </header>
      <ol className="support-messages">
        {conversation.messages.map((message) => (
          <li key={message.id} className={message.fromSupport ? "from-support" : "from-me"}>
            <span className="support-sender">{message.fromSupport ? t("{name} · Mesob support", { name: message.senderName }) : t("You")}</span>
            <p>{message.body}</p>
            <time dateTime={message.createdAt}>{showMoment(message.createdAt, lang, calendar, { short: true })}</time>
          </li>
        ))}
      </ol>
      <div ref={end} />
      {!closed && conversation.waitingOn === "support" && <p className="support-note">{t("Thanks! The Mesob team will answer here soon.")}</p>}
      <form className="support-reply" onSubmit={(event) => void send(event)} noValidate>
        <label className="visually-hidden" htmlFor="support-reply">{t("Your message")}</label>
        <textarea id="support-reply" value={reply} onChange={(event) => setReply(event.target.value)} rows={3} maxLength={supportLimits.message.max}
          placeholder={closed ? t("Write here to open it again…") : t("Write a message…")} />
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <div className="support-actions">
          <button type="submit" className="button button-dark" disabled={busy || !reply.trim()}>{busy ? t("Sending…") : <>{t("Send")} <span>↗</span></>}</button>
          {!closed && <button type="button" className="text-button" onClick={() => void close()} disabled={busy}>{t("It's solved, close it")}</button>}
        </div>
      </form>
    </section>
  );
}
