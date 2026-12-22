"use client";

import { useCallback, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { type ActivityGroup, type ActivityItem, type ActivityPage, activityGroupLabels, activityGroups } from "../lib/activity";

// Admin → Activity (super admin only): what everyone did, newest first. Filter by group, or press a
// name to see only that person; "Open" goes to the part of Admin where it can be looked at.

const dayLabel = (at: string) => {
  const day = new Date(at);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};
const timeLabel = (at: string) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export default function ActivityAdmin({ openTab }: { openTab: (tab: string) => void }) {
  const [group, setGroup] = useState<ActivityGroup | "">("");
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [today, setToday] = useState<ActivityPage["today"] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams();
      if (group) query.set("group", group);
      if (person) query.set("person", person.id);
      if (before) query.set("before", before);
      const response = await fetch(`/api/admin/activity?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The activity could not be loaded."));
      const page = await response.json() as ActivityPage;
      setItems((current) => before ? [...current, ...page.items] : page.items);
      setNext(page.next);
      setToday(page.today);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The activity could not be loaded.");
    } finally {
      setBusy(false);
    }
  }, [group, person]);

  useEffect(() => { void load(); }, [load]);

  let lastDay = "";
  return (
    <section className="activity-admin">
      <p className="support-note">Everything people do on Mesob, newest first: your admins and support team, delivery people, shop and service owners, dealers and customers. Press a name to see only what that person did.</p>

      {today && (
        <div className="activity-today" aria-label="Last 24 hours">
          {activityGroups.map((name) => (
            <button type="button" key={name} className={`activity-today-tile activity-${name}${group === name ? " selected" : ""}`}
              aria-pressed={group === name} onClick={() => { setPerson(null); setGroup(group === name ? "" : name); }}>
              <b>{today[name]}</b><span>{activityGroupLabels[name]}</span><small>last 24 hours</small>
            </button>
          ))}
        </div>
      )}

      {(group || person) && (
        <p className="activity-filter">
          Showing {person ? <b>{person.name}</b> : <b>{activityGroupLabels[group as ActivityGroup]}</b>}
          <button type="button" className="text-button" onClick={() => { setGroup(""); setPerson(null); }}>Show everyone</button>
        </p>
      )}

      {error && <p className="portal-error" role="alert">{error}</p>}
      {!busy && items.length === 0 && !error && <p className="support-note">Nothing yet.</p>}

      <ol className="activity-feed">
        {items.map((item) => {
          const day = dayLabel(item.at);
          const heading = day !== lastDay;
          lastDay = day;
          return (
            <li key={item.id} className={heading ? "activity-new-day" : ""}>
              {heading && <h3>{day}</h3>}
              <div className="activity-row">
                <time dateTime={item.at}>{timeLabel(item.at)}</time>
                <span className={`activity-dot activity-${item.group}`} aria-hidden="true" />
                <p>
                  {item.personId ? (
                    <button type="button" className="activity-person" onClick={() => { setGroup(""); setPerson({ id: item.personId!, name: item.personName }); }}>{item.personName}</button>
                  ) : <b>{item.personName}</b>}
                  {" "}{item.action}
                  <small className={`activity-tag activity-${item.group}`}>{activityGroupLabels[item.group]}</small>
                </p>
                {item.tab && <button type="button" className="text-button" onClick={() => openTab(item.tab!)}>Open</button>}
              </div>
            </li>
          );
        })}
      </ol>
      {busy && <p className="support-note">Loading…</p>}
      {next && !busy && <button type="button" className="button button-outline activity-more" onClick={() => void load(next)}>Show older</button>}
    </section>
  );
}
