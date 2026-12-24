"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { usePreferences } from "../components/Preferences";
import { showDay } from "../lib/ethiopianCalendar";
import {
  addisToday, dateTitleIn, daysBetween, holidayPresets, nextOccurrence, type Occasion, occasionIcons, occasionNames, occasions,
  remindChoices, type SavedDate,
} from "../lib/datesToRemember";

// Account → Dates to remember: birthdays, anniversaries and holidays of the people the customer
// loves. Mesob reminds them a few days before (notification, email, Telegram).

type Draft = { personName: string; occasion: Occasion; label: string; date: string; remindDays: number };
const emptyDraft: Draft = { personName: "", occasion: "birthday", label: "", date: "", remindDays: 7 };

export default function DatesToRemember() {
  const { t, lang, calendar } = usePreferences();
  const [dates, setDates] = useState<SavedDate[] | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/account/dates", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, t("Your dates could not be loaded.")));
        setDates(((await response.json()) as { dates: SavedDate[] }).dates);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : t("Your dates could not be loaded.")));
  }, [t]);

  const today = addisToday();
  const sorted = (list: SavedDate[]) => [...list].sort((a, b) => nextOccurrence(a.month, a.day, today).localeCompare(nextOccurrence(b.month, b.day, today)));

  async function save(input: Omit<SavedDate, "id">) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/account/dates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      if (!response.ok) throw new Error(await readApiError(response, t("This date couldn't be saved. Please try again.")));
      const saved = (await response.json()) as SavedDate;
      setDates((current) => sorted([...(current ?? []), saved]));
      setNotice(t("Saved. We'll remind you {days} days before.", { days: saved.remindDays }));
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t("This date couldn't be saved. Please try again."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.personName.trim()) { setError(t("Who is it for? Add their name.")); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) { setError(t("Choose the date.")); return; }
    const [, month, day] = draft.date.split("-").map(Number);
    if (await save({ personName: draft.personName, occasion: draft.occasion, label: draft.label, month, day, remindDays: draft.remindDays })) {
      setDraft({ ...emptyDraft, remindDays: draft.remindDays });
    }
  }

  async function remove(id: string) {
    setError("");
    setNotice("");
    const response = await fetch(`/api/account/dates/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) { setError(t("This date couldn't be removed. Please try again.")); return; }
    setDates((current) => (current ?? []).filter((date) => date.id !== id));
  }

  const forWhom = draft.personName.trim();

  return (
    <section className="account-content dates-remember" id="dates">
      <div className="dates-intro">
        <span aria-hidden="true">🗓</span>
        <div>
          <h2>{t("Never miss a day that matters")}</h2>
          <p>{t("Add birthdays, anniversaries and holidays of the people you love. We'll remind you a few days before, by notification, email and Telegram, so their gift arrives on time.")}</p>
        </div>
      </div>

      <form className="dates-form" onSubmit={(event) => void submit(event)} noValidate>
        <label className="field-label">{t("Who is it for?")}
          <input value={draft.personName} maxLength={60} placeholder={t("e.g. Hanna, Mom")} onChange={(event) => setDraft({ ...draft, personName: event.target.value })} />
        </label>
        <div className="field-label">
          <span>{t("What day is it?")}</span>
          <div className="dates-occasions" role="radiogroup">
            {occasions.map((occasion) => (
              <button key={occasion} type="button" role="radio" aria-checked={draft.occasion === occasion} className={draft.occasion === occasion ? "chosen" : ""} onClick={() => setDraft({ ...draft, occasion })}>
                <span aria-hidden="true">{occasionIcons[occasion]}</span> {t(occasionNames[occasion])}
              </button>
            ))}
          </div>
        </div>
        {(draft.occasion === "holiday" || draft.occasion === "other") && (
          <label className="field-label">{t("Name the day")} <span>{t("OPTIONAL")}</span>
            <input value={draft.label} maxLength={60} placeholder={draft.occasion === "holiday" ? t("e.g. Fasika") : t("e.g. First day at work")} onChange={(event) => setDraft({ ...draft, label: event.target.value })} />
          </label>
        )}
        <label className="field-label">{t("Date")}
          <input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} />
          {draft.date && calendar === "ethiopian" && <small className="dates-ethiopian">{showDay(draft.date, lang, "ethiopian", { year: false })}</small>}
        </label>
        <label className="field-label">{t("Remind me")}
          <select value={draft.remindDays} onChange={(event) => setDraft({ ...draft, remindDays: Number(event.target.value) })}>
            {remindChoices.map((days) => <option key={days} value={days}>{days === 1 ? t("1 day before") : t("{days} days before", { days })}</option>)}
          </select>
        </label>
        <button type="submit" className="button button-dark" disabled={busy}>{busy ? t("Saving…") : t("Add this date")} <span>+</span></button>
      </form>

      <div className="dates-holidays">
        <small>{forWhom ? t("Or add a holiday with {name} in one tap:", { name: forWhom }) : t("Add a holiday in one tap (type who it's with above first):")}</small>
        <div>
          {holidayPresets.map((holiday) => (
            <button key={holiday.label} type="button" disabled={busy || !forWhom}
              onClick={() => void save({ personName: forWhom, occasion: "holiday", label: t(holiday.label), month: holiday.month, day: holiday.day, remindDays: draft.remindDays }).then((ok) => { if (ok) setDraft({ ...emptyDraft, remindDays: draft.remindDays }); })}>
              <span aria-hidden="true">{holiday.icon}</span> {t(holiday.label)}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      {dates === null ? (
        !error && <p className="dates-loading">{t("Loading…")}</p>
      ) : dates.length === 0 ? (
        <div className="orders-empty dates-empty">
          <span>♡</span>
          <h3>{t("No dates yet.")}</h3>
          <p>{t("Start with someone's birthday. We'll take it from there.")}</p>
        </div>
      ) : (
        <ul className="dates-list">
          {dates.map((date) => {
            const next = nextOccurrence(date.month, date.day, today);
            const days = daysBetween(today, next);
            return (
              <li key={date.id} className={days <= date.remindDays ? "soon" : ""}>
                <span className="dates-icon" aria-hidden="true">{occasionIcons[date.occasion]}</span>
                <div>
                  <b>{dateTitleIn(date, lang)}</b>
                  <small>{showDay(next, lang, calendar, { year: false })} · {days === 0 ? t("today") : days === 1 ? t("tomorrow") : t("in {days} days", { days })} · {t("reminder {days} days before", { days: date.remindDays })}</small>
                </div>
                {days <= date.remindDays && <a className="button button-dark dates-find" href="/#shop">{t("Find a gift")} <span>→</span></a>}
                <button type="button" className="text-button" onClick={() => void remove(date.id)} aria-label={t("Remove")}>{t("Remove")}</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
