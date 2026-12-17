"use client";

import { type ReactNode, useEffect, useId, useState } from "react";
import { ethiopianMonth, ethiopianMonthLength, fromEthiopian, isDay, showDay, toEthiopian } from "../lib/ethiopianCalendar";
import { usePreferences } from "./Preferences";

type Parts = { year: number; month: number; day: number };
const none: Parts = { year: 0, month: 0, day: 0 };
const partsOf = (value: string): Parts => (isDay(value) ? toEthiopian(value) : none);
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);

/**
 * A day, picked in the Gregorian or the Ethiopian calendar: the choice is the person's, for every
 * date on the site. The value is always the Gregorian day (YYYY-MM-DD), or "" while none is chosen.
 */
export default function DateField({ label, value, onChange, min, max, invalid = false, describedBy }: {
  label: ReactNode;
  value: string;
  onChange: (day: string) => void;
  min?: string;
  max?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const { t, lang, calendar, setCalendar } = usePreferences();
  const id = useId();
  // The Ethiopian day, month and year, which may be chosen one at a time.
  const [parts, setParts] = useState<Parts>(() => partsOf(value));
  useEffect(() => { setParts(partsOf(value)); }, [value]);

  const thisYear = toEthiopian(new Date().toISOString().slice(0, 10)).year;
  const firstYear = min ? toEthiopian(min).year : Math.min(thisYear - 1, parts.year || thisYear);
  const lastYear = max ? toEthiopian(max).year : Math.max(thisYear + 3, parts.year);
  const years = range(Math.min(firstYear, parts.year || firstYear), Math.max(lastYear, parts.year));
  const year = parts.year || (years.length === 1 ? years[0] : 0);
  const allowed = (from: string, to: string) => (!min || to >= min) && (!max || from <= max);
  const months = range(1, 13).filter((month) => !year || month === parts.month ||
    allowed(fromEthiopian({ year, month, day: 1 }), fromEthiopian({ year, month, day: ethiopianMonthLength(year, month) })));
  const days = range(1, parts.month ? ethiopianMonthLength(year || 3, parts.month) : 30).filter((day) => {
    if (!year || !parts.month || day === parts.day) return true;
    const date = fromEthiopian({ year, month: parts.month, day });
    return allowed(date, date);
  });

  function pick(change: Partial<Parts>) {
    const next = { ...parts, year, ...change };
    if (!next.year || !next.month || !next.day) return setParts(next);
    next.day = Math.min(next.day, ethiopianMonthLength(next.year, next.month));
    let day = fromEthiopian(next);
    // Another month or year may leave the chosen day just outside the days on offer.
    if (min && day < min) day = min;
    if (max && day > max) day = max;
    setParts(toEthiopian(day));
    onChange(day);
  }

  const select = (name: "day" | "month" | "year", text: string, options: number[], show: (option: number) => string) => (
    <select id={name === "day" ? id : undefined} aria-label={text} value={(name === "year" ? year : parts[name]) || ""} aria-invalid={invalid || undefined} aria-describedby={describedBy}
      onChange={(event) => pick({ [name]: Number(event.target.value) })}>
      <option value="" disabled>{text}</option>
      {options.map((option) => <option key={option} value={option}>{show(option)}</option>)}
    </select>
  );

  return (
    <div className="field-label date-field">
      <label htmlFor={id}>{label}</label>
      <span className="calendar-choice" role="group" aria-label={t("Calendar")}>
        {(["gregorian", "ethiopian"] as const).map((kind) => (
          <button type="button" key={kind} className={calendar === kind ? "selected" : ""} aria-pressed={calendar === kind} onClick={() => setCalendar(kind)}>
            {kind === "gregorian" ? t("Gregorian") : t("Ethiopian")}
          </button>
        ))}
      </span>
      {calendar === "gregorian" ? (
        <input id={id} type="date" value={value} min={min} max={max} aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <span className="ethiopian-date">
          {select("day", t("Day"), days, String)}
          {select("month", t("Month"), months, (month) => `${ethiopianMonth(month, lang)} (${month})`)}
          {select("year", t("Year"), years, String)}
        </span>
      )}
      {isDay(value) && <small className="other-calendar">= {showDay(value, lang, calendar === "gregorian" ? "ethiopian" : "gregorian")}</small>}
    </div>
  );
}
