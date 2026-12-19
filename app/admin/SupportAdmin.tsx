"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { readApiError } from "../components/form";
import type { StaffConversation, StaffConversationDetail, SupportCounts, SupportTeamMember, SupportView } from "../lib/support";

// Admin → Support: customers' messages, for the support team (full admins and admins given
// "Customer support" in Admin → Users). "Waiting" is what needs an answer and isn't someone
// else's; taking a conversation (or answering it) makes it yours, so two people don't answer the
// same customer. The customer gets each answer as a notification, by email and on Telegram.

type Inbox = { conversations: StaffConversation[]; counts: SupportCounts; team: SupportTeamMember[]; me: string };

const views: { id: SupportView; label: string }[] = [
  { id: "waiting", label: "Waiting for an answer" },
  { id: "mine", label: "Mine" },
  { id: "open", label: "All open" },
  { id: "closed", label: "Closed" },
];
const REFRESH_MS = 20_000;
const when = (moment: string) => new Date(moment).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const roleNames: Record<string, string> = { customer: "Customer", shop_owner: "Shop owner", service_owner: "Service owner", delivery: "Delivery", admin: "Admin" };

export default function SupportAdmin({ onCount }: { onCount?: () => void }) {
  const [view, setView] = useState<SupportView>("waiting");
  const [search, setSearch] = useState("");
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ view, ...(search.trim() ? { q: search.trim() } : {}) });
    const response = await fetch(`/api/admin/support?${params}`, { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The support messages could not be loaded."));
    setInbox(await response.json() as Inbox);
    setError("");
  }, [view, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The support messages could not be loaded.")), search ? 300 : 0);
    const refresh = window.setInterval(() => { if (!document.hidden) void load().catch(() => undefined); }, REFRESH_MS);
    return () => { window.clearTimeout(timer); window.clearInterval(refresh); };
  }, [load, search]);

  // Opened from a notification: /admin?tab=support&conversation=…
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("conversation");
    if (asked) setOpenId(asked);
  }, []);

  const changed = () => { void load().catch(() => undefined); onCount?.(); };

  return (
    <section className="support-admin" aria-label="Customer support">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Customer support</p>
          <h2>Messages from customers</h2>
          <p>Answer here; the customer gets a notification, an email and a Telegram message. Take a conversation to make it yours. Give someone the &quot;Customer support&quot; part in Users to add them to the team.</p>
        </div>
      </div>
      <div className="support-admin-bar">
        <div className="category-row" role="group" aria-label="Which messages">
          {views.map((item) => (
            <button type="button" key={item.id} className={`category-chip${view === item.id ? " active" : ""}`} aria-pressed={view === item.id} onClick={() => { setView(item.id); setOpenId(null); }}>
              {item.label} {item.id !== "closed" && inbox && <small>{inbox.counts[item.id]}</small>}
            </button>
          ))}
        </div>
        <input type="search" className="support-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, phone, email, order or subject" aria-label="Search support messages" />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {inbox === null ? !error && <p>Loading…</p> : (
        <div className={`support-layout${openId ? " support-open" : ""}`}>
          <aside className="support-list" aria-label="Conversations">
            {inbox.conversations.length === 0 ? (
              <p className="support-empty">{view === "waiting" ? "Nothing is waiting. Well done!" : "No conversations here."}</p>
            ) : (
              <ul>
                {inbox.conversations.map((item) => (
                  <li key={item.id}>
                    <button type="button" className={`support-list-item${item.id === openId ? " selected" : ""}`} onClick={() => setOpenId(item.id)} aria-current={item.id === openId}>
                      <span className="support-list-top">
                        <b>{item.customer.name}</b>
                        {item.status === "open" && item.waitingOn === "support" && <span className="support-dot" aria-label="Waiting for an answer" />}
                      </span>
                      <span className="support-list-subject">{item.subject}</span>
                      <small>{item.lastMessage}</small>
                      <span className="support-list-meta">
                        <span className={`support-pill support-${item.status === "closed" ? "closed" : item.waitingOn}`}>
                          {item.status === "closed" ? "Closed" : item.waitingOn === "support" ? "Needs an answer" : "Answered"}
                        </span>
                        <span>{item.assignedTo ? (item.assignedTo.id === inbox.me ? "You" : item.assignedTo.name.split(" ")[0]) : "Nobody yet"} · {when(item.updatedAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div className="support-pane">
            {openId
              ? <StaffConversationPane key={openId} id={openId} team={inbox.team} me={inbox.me} onChange={changed} onBack={() => setOpenId(null)} />
              : <div className="support-placeholder"><span aria-hidden="true">💬</span><p>Choose a conversation to read and answer it.</p></div>}
          </div>
        </div>
      )}
    </section>
  );
}

function StaffConversationPane({ id, team, me, onChange, onBack }: { id: string; team: SupportTeamMember[]; me: string; onChange: () => void; onBack: () => void }) {
  const [conversation, setConversation] = useState<StaffConversationDetail | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef(0);

  const load = useCallback(async () => {
    const response = await fetch(`/api/admin/support/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "This conversation no longer exists."));
    setConversation(await response.json() as StaffConversationDetail);
  }, [id]);

  useEffect(() => {
    void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "This conversation no longer exists."));
    const timer = window.setInterval(() => { if (!document.hidden) void load().catch(() => undefined); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const count = conversation?.messages.length ?? 0;
    if (count > seen.current) end.current?.scrollIntoView({ block: "nearest", behavior: seen.current ? "smooth" : "instant" });
    seen.current = count;
  }, [conversation]);

  async function act(init: RequestInit, after?: () => void) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/support/${encodeURIComponent(id)}`, { headers: { "Content-Type": "application/json" }, ...init });
      if (!response.ok) throw new Error(await readApiError(response, "Something went wrong. Please try again."));
      after?.();
      await load();
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (!reply.trim()) return;
    void act({ method: "POST", body: JSON.stringify({ message: reply }) }, () => setReply(""));
  }

  if (!conversation) return error ? <p className="form-error" role="alert">{error}</p> : <p>Loading…</p>;
  const closed = conversation.status === "closed";
  const someoneElse = conversation.assignedTo && conversation.assignedTo.id !== me ? conversation.assignedTo : null;
  return (
    <section className="support-conversation" aria-label={conversation.subject}>
      <header className="support-conversation-head">
        <button type="button" className="text-button support-back" onClick={onBack}>← All conversations</button>
        <h2>{conversation.subject}</h2>
        <div className="support-person">
          <b>{conversation.customer.name}</b>
          <span>{conversation.customer.roles.map((role) => roleNames[role] || role).join(", ")}</span>
          {conversation.customer.phone && <a href={`tel:${conversation.customer.phone}`}>{conversation.customer.phone}</a>}
          {conversation.customer.email && <a href={`mailto:${conversation.customer.email}`}>{conversation.customer.email}</a>}
        </div>
        {conversation.order && <p className="support-about">About order <a href={`/admin?tab=orders&order=${encodeURIComponent(conversation.order.id)}`}>{conversation.order.number}</a></p>}
        {conversation.orders.length > 0 && (
          <details className="support-orders">
            <summary>Their latest orders ({conversation.orders.length})</summary>
            <ul>
              {conversation.orders.map((order) => (
                <li key={order.id}><a href={`/admin?tab=orders&order=${encodeURIComponent(order.id)}`}>{order.number}</a> · {order.status} · {order.paymentStatus} · {when(order.placedAt)}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="support-controls">
          <label>Answered by{" "}
            <select value={conversation.assignedTo?.id ?? ""} disabled={busy} onChange={(event) => void act({ method: "PATCH", body: JSON.stringify({ assign: event.target.value || null }) })}>
              <option value="">Nobody yet</option>
              {team.map((member) => <option key={member.id} value={member.id}>{member.id === me ? `${member.name} (you)` : member.name}</option>)}
            </select>
          </label>
          {conversation.assignedTo?.id !== me && <button type="button" className="button button-outline" disabled={busy} onClick={() => void act({ method: "PATCH", body: JSON.stringify({ assign: "me" }) })}>Take it</button>}
          <button type="button" className="text-button" disabled={busy} onClick={() => void act({ method: "PATCH", body: JSON.stringify({ status: closed ? "open" : "closed" }) })}>{closed ? "Open it again" : "Close (solved)"}</button>
        </div>
        {someoneElse && !closed && <p className="support-note">{someoneElse.name} is answering this one.</p>}
      </header>
      <ol className="support-messages">
        {conversation.messages.map((message) => (
          <li key={message.id} className={message.fromSupport ? "from-me" : "from-support"}>
            <span className="support-sender">{message.fromSupport ? `${message.senderName} · Mesob support` : message.senderName}</span>
            <p>{message.body}</p>
            <time dateTime={message.createdAt}>{when(message.createdAt)}</time>
          </li>
        ))}
      </ol>
      <div ref={end} />
      <form className="support-reply" onSubmit={send} noValidate>
        <label className="visually-hidden" htmlFor="support-answer">Your answer</label>
        <textarea id="support-answer" value={reply} onChange={(event) => setReply(event.target.value)} rows={4} maxLength={2000}
          placeholder={`Answer ${conversation.customer.name.split(" ")[0]}…`} />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="support-actions">
          <button type="submit" className="button button-dark" disabled={busy || !reply.trim()}>{busy ? "Sending…" : <>Send answer <span>↗</span></>}</button>
          <small>{conversation.assignedTo ? "" : "Answering makes it yours."}</small>
        </div>
      </form>
    </section>
  );
}
