"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { audienceNames, broadcastAudiences, broadcastLimits, fromMesob, fromMesobAm, type Broadcast, type BroadcastAudience, type MessagePerson } from "../lib/broadcasts";

// Admin → Send a message (super admins): write to everyone, to some groups, or to particular people.
// It shows as from Mesob. Each person gets it once, in their bell, and by email or Telegram if they
// turned those on.

type Loaded = { counts: Record<string, number>; history: Broadcast[] };

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;
const roleNames: Record<string, string> = { customer: "Customer", admin: "Team", delivery: "Delivery", shop_owner: "Shop owner", service_owner: "Service owner" };
const when = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function BroadcastAdmin() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [everyone, setEveryone] = useState(false);
  const [groups, setGroups] = useState<BroadcastAudience[]>([]);
  const [mode, setMode] = useState<"groups" | "people">("groups");
  const [chosenPeople, setChosenPeople] = useState<MessagePerson[]>([]);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<MessagePerson[]>([]);
  const [message, setMessage] = useState("");
  const [messageAm, setMessageAm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/broadcasts", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The messages could not be loaded."));
    setLoaded(await response.json() as Loaded);
  }, []);
  useEffect(() => { load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The messages could not be loaded.")); }, [load]);

  // Search people as the admin types, a moment after they stop.
  useEffect(() => {
    const query = search.trim();
    if (mode !== "people" || query.length < 2) { setFound([]); return; }
    const timer = window.setTimeout(() => {
      void fetch(`/api/admin/broadcasts?find=${encodeURIComponent(query)}`, { cache: "no-store" })
        .then(async (response) => (response.ok ? (await response.json() as { people: MessagePerson[] }).people : []))
        .then(setFound)
        .catch(() => setFound([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, mode]);
  const addPerson = (person: MessagePerson) => {
    setChosenPeople((current) => (current.some((item) => item.id === person.id) || current.length >= broadcastLimits.people ? current : [...current, person]));
    setSearch("");
    setFound([]);
  };
  const removePerson = (id: string) => setChosenPeople((current) => current.filter((item) => item.id !== id));

  const toggle = (group: BroadcastAudience) => setGroups((current) => (current.includes(group) ? current.filter((item) => item !== group) : [...current, group]));
  // People in several groups get it once, so the total is "up to" the sum.
  const toPeople = mode === "people";
  const reach = toPeople ? chosenPeople.length : everyone ? loaded?.counts.everyone ?? 0 : groups.reduce((sum, group) => sum + (loaded?.counts[group] ?? 0), 0);
  const upTo = !toPeople && !everyone && groups.length > 1 ? "up to " : "";
  const chosen = toPeople ? chosenPeople.map((person) => person.name).join(", ") : everyone ? "everyone" : groups.map((group) => audienceNames[group].toLowerCase()).join(", ");

  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (toPeople ? !chosenPeople.length : !everyone && !groups.length) return setError(toPeople ? "Choose at least one person." : "Choose who gets the message.");
    if (!message.trim()) return setError("Write the message.");
    if (!window.confirm(`Send this message from Mesob to ${chosen} (${upTo}${people(reach)})? It can't be taken back.`)) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/broadcasts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPeople ? { people: chosenPeople.map((person) => person.id), message, messageAm } : { everyone, audiences: groups, message, messageAm }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The message could not be sent."));
      const { recipients } = await response.json() as { recipients: number };
      setNotice(`Sent to ${recipients} ${recipients === 1 ? "person" : "people"}. They see it in their notifications, and by email or Telegram if they turned those on.`);
      setMessage("");
      setMessageAm("");
      setChosenPeople([]);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The message could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="word-cards-admin broadcast-admin" aria-label="Send a message">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Super admin</p>
          <h2>Send a message</h2>
          <p>Write to everyone at once, to some groups, or to particular people: news, a holiday greeting, a change in how Mesob works, a word to one customer. It shows as from Mesob, not from you. Each person gets it once in their notifications, and by email or Telegram if they turned those on.</p>
        </div>
      </div>
      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <form className="product-editor broadcast-form" onSubmit={send} noValidate>
        <div className="broadcast-mode" role="tablist" aria-label="Who gets it">
          <button type="button" role="tab" aria-selected={!toPeople} className={!toPeople ? "active" : ""} onClick={() => setMode("groups")}>Groups</button>
          <button type="button" role="tab" aria-selected={toPeople} className={toPeople ? "active" : ""} onClick={() => setMode("people")}>Particular people</button>
        </div>
        {toPeople ? (
          <fieldset className="broadcast-people">
            <legend>Who gets it</legend>
            <label className="field-label">Find someone <span>Name, email or phone</span>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="e.g. Hanna, hanna@…, 0911…" autoComplete="off"
                disabled={chosenPeople.length >= broadcastLimits.people} />
            </label>
            {found.length > 0 && (
              <ul className="broadcast-found">
                {found.map((person) => {
                  const added = chosenPeople.some((item) => item.id === person.id);
                  return (
                    <li key={person.id}>
                      <button type="button" onClick={() => addPerson(person)} disabled={added}>
                        <b>{person.name}</b>
                        <small>{[person.contact, ...person.roles.map((role) => roleNames[role] ?? role)].filter(Boolean).join(" · ")}</small>
                        <span>{added ? "Added" : "+ Add"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {search.trim().length >= 2 && !found.length && <small className="shipping-note">Nobody found yet. Keep typing, or try their email or phone.</small>}
            {chosenPeople.length > 0 ? (
              <ul className="broadcast-chosen" aria-label="Chosen people">
                {chosenPeople.map((person) => (
                  <li key={person.id}>{person.name}<button type="button" onClick={() => removePerson(person.id)} aria-label={`Remove ${person.name}`}>×</button></li>
                ))}
              </ul>
            ) : <small className="shipping-note">Nobody chosen yet. Up to {broadcastLimits.people} people in one message.</small>}
          </fieldset>
        ) : (
        <fieldset className="broadcast-groups">
          <legend>Who gets it</legend>
          <label className={`broadcast-group everyone${everyone ? " chosen" : ""}`}>
            <input type="checkbox" checked={everyone} onChange={(event) => setEveryone(event.target.checked)} />
            <b>Everyone</b><small>{loaded ? people(loaded.counts.everyone) : "…"}</small>
          </label>
          {broadcastAudiences.map((group) => (
            <label key={group} className={`broadcast-group${!everyone && groups.includes(group) ? " chosen" : ""}${everyone ? " muted" : ""}`}>
              <input type="checkbox" disabled={everyone} checked={everyone || groups.includes(group)} onChange={() => toggle(group)} />
              <b>{audienceNames[group]}</b><small>{loaded ? people(loaded.counts[group] ?? 0) : "…"}</small>
            </label>
          ))}
        </fieldset>
        )}
        <label className="field-label">Message (English)
          <textarea rows={4} maxLength={broadcastLimits.message} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="e.g. Melkam Genna! Orders placed today arrive before the holiday." />
          <small className="character-count">{message.length}/{broadcastLimits.message}</small>
        </label>
        <label className="field-label">Message in Amharic <span>Optional: people who use Mesob in Amharic see this one</span>
          <textarea rows={4} maxLength={broadcastLimits.message} value={messageAm} onChange={(event) => setMessageAm(event.target.value)} placeholder="ለምሳሌ፦ መልካም ገና!" lang="am" />
        </label>
        {message.trim() && (
          <div className="broadcast-preview" aria-label="How it looks">
            <span>How it looks in the bell</span>
            <p>{fromMesob(message.trim())}</p>
            {messageAm.trim() && <p lang="am">{fromMesobAm(messageAm.trim())}</p>}
          </div>
        )}
        <button type="submit" className="button button-dark" disabled={busy || !loaded}>
          {busy ? "Sending…" : reach ? `Send to ${upTo}${people(reach)}` : "Send"} <span>↗</span>
        </button>
        <small className="shipping-note">At most {broadcastLimits.perDay} messages to groups and {broadcastLimits.peoplePerDay} to people a day. Accounts that are suspended don&apos;t get them; you don&apos;t get your own.</small>
      </form>

      <h3 className="broadcast-history-title">Sent before</h3>
      {loaded && !loaded.history.length && <p className="word-card-empty">No messages sent yet.</p>}
      <ul className="broadcast-history">
        {loaded?.history.map((item) => (
          <li key={item.id}>
            <div><b>{item.people ? item.people.join(", ") : item.audiences.includes("everyone" as BroadcastAudience) ? "Everyone" : item.audiences.map((group) => audienceNames[group] ?? group).join(", ")}</b>
              <small>{when(item.createdAt)} · {people(item.recipients)}{item.sentBy ? ` · by ${item.sentBy}` : ""}</small></div>
            <p>{item.message}</p>
            {item.messageAm && <p lang="am">{item.messageAm}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
