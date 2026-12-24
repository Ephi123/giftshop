"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "./Preferences";
import { showDay } from "../lib/ethiopianCalendar";
import type { Translate } from "../lib/i18n";
import { addisToday, dateTitleIn, daysBetween, nextOccurrence, occasionIcons, type SavedDate } from "../lib/datesToRemember";

// On the shop: the signed-in customer's next date to remember, when it's close, with a nudge to
// find a gift. Without any dates, an invitation to add some (once, until dismissed).

const DISMISS_KEY = "mesob-upcoming-date-dismissed";

export default function UpcomingDate({ signedIn, translate }: { signedIn: boolean; translate?: Translate }) {
  const preferences = usePreferences();
  const t = translate ?? preferences.t;
  const { lang, calendar } = preferences;
  const [dates, setDates] = useState<SavedDate[] | null>(null);
  const [dismissed, setDismissed] = useState("");

  useEffect(() => {
    try { setDismissed(window.localStorage.getItem(DISMISS_KEY) || ""); } catch { /* storage blocked: show it */ }
    if (!signedIn) return;
    let active = true;
    void fetch("/api/account/dates", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { dates: SavedDate[] }).dates : null))
      .then((list) => { if (active && list) setDates(list); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [signedIn]);

  if (!signedIn || dates === null) return null;
  const today = addisToday();
  const dismiss = (key: string) => {
    try { window.localStorage.setItem(DISMISS_KEY, key); } catch { /* storage blocked: hidden for this visit */ }
    setDismissed(key);
  };

  if (dates.length === 0) {
    if (dismissed === "invite") return null;
    return (
      <aside className="upcoming-date upcoming-invite">
        <span aria-hidden="true">🗓</span>
        <p><b>{t("Never miss a birthday again.")}</b> {t("Add the days that matter and we'll remind you before each one.")}</p>
        <a className="button button-outline" href="/account/dates">{t("Add dates")} <span>→</span></a>
        <button type="button" className="upcoming-close" onClick={() => dismiss("invite")} aria-label={t("Dismiss")}>×</button>
      </aside>
    );
  }

  const soonest = dates
    .map((date) => ({ date, next: nextOccurrence(date.month, date.day, today) }))
    .map((item) => ({ ...item, days: daysBetween(today, item.next) }))
    .filter((item) => item.days <= Math.max(14, item.date.remindDays))
    .sort((a, b) => a.days - b.days)[0];
  if (!soonest) return null;
  const key = `${soonest.date.id}:${soonest.next}`;
  if (dismissed === key) return null;
  const { date, days, next } = soonest;
  const title = dateTitleIn(date, lang);
  return (
    <aside className="upcoming-date">
      <span aria-hidden="true">{occasionIcons[date.occasion]}</span>
      <p>
        <b>{title}</b>{" "}
        {days === 0 ? t("is today!") : days === 1 ? t("is tomorrow.") : t("is in {days} days.", { days })}{" "}
        <small>{showDay(next, lang, calendar, { year: false, weekday: true })}</small>
      </p>
      <a className="button button-dark" href="#shop">{t("Find a gift for {name}", { name: date.personName })} <span>→</span></a>
      <button type="button" className="upcoming-close" onClick={() => dismiss(key)} aria-label={t("Dismiss")}>×</button>
    </aside>
  );
}
