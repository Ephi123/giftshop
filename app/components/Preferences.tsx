"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { CalendarKind } from "../lib/ethiopianCalendar";
import { LANG_COOKIE, THEME_STORAGE_KEY, translator, type Lang, type Translate } from "../lib/i18n";

type Theme = "light" | "dark";
const CALENDAR_KEY = "mesbo-calendar";

type Preferences = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Translate;
  theme: Theme;
  toggleTheme: () => void;
  /** The calendar this person picks dates in. */
  calendar: CalendarKind;
  setCalendar: (calendar: CalendarKind) => void;
};

const PreferencesContext = createContext<Preferences | null>(null);

export function PreferencesProvider({ initialLang, children }: { initialLang: Lang; children: ReactNode }) {
  const router = useRouter();
  const [lang, setLangState] = useState<Lang>(initialLang);
  // The boot script in <head> has already set data-theme; read it after mount.
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    // Follow the device setting until the visitor picks a theme themselves.
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => {
      if (localStorage.getItem(THEME_STORAGE_KEY)) return;
      const next: Theme = media.matches ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      setTheme(next);
    };
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);

  const [calendar, setCalendarState] = useState<CalendarKind>("gregorian");
  useEffect(() => {
    try { if (localStorage.getItem(CALENDAR_KEY) === "ethiopian") setCalendarState("ethiopian"); } catch { /* private mode */ }
  }, []);
  const setCalendar = useCallback((next: CalendarKind) => {
    try { localStorage.setItem(CALENDAR_KEY, next); } catch { /* private mode */ }
    setCalendarState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const next: Theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* private mode */ }
    setTheme(next);
  }, []);

  const setLang = useCallback((next: Lang) => {
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
    setLangState(next);
    // Server-rendered parts (page titles, gift pages) pick up the cookie.
    router.refresh();
  }, [router]);

  const value = useMemo(() => ({ lang, setLang, t: translator(lang), theme, toggleTheme, calendar, setCalendar }), [lang, setLang, theme, toggleTheme, calendar, setCalendar]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): Preferences {
  const value = useContext(PreferencesContext);
  const words = useContext(WordsContext);
  if (!value) throw new Error("usePreferences must be used inside PreferencesProvider.");
  return words ? { ...value, t: words } : value;
}

// The home page's event look can change any of its fixed words: everything inside <LookWords>
// translates with it.
const WordsContext = createContext<Translate | null>(null);
export function LookWords({ t, children }: { t: Translate; children: ReactNode }) {
  return <WordsContext.Provider value={t}>{children}</WordsContext.Provider>;
}

/** Shorthand for the translate function. */
export function useT(): Translate {
  return usePreferences().t;
}

/** Sun/moon and English/Amharic switches, shown in the header and the mobile menu. */
export function PreferenceToggles({ tabIndex }: { tabIndex?: number }) {
  const { lang, setLang, theme, toggleTheme, t } = usePreferences();
  const dark = theme === "dark";
  return (
    <div className="pref-toggles">
      <button
        type="button"
        className="pref-toggle pref-lang"
        onClick={() => setLang(lang === "am" ? "en" : "am")}
        aria-label={lang === "am" ? "Switch to English" : "ወደ አማርኛ ቀይር (Switch to Amharic)"}
        title={lang === "am" ? "English" : "አማርኛ"}
        tabIndex={tabIndex}
      >
        {lang === "am" ? "EN" : <span lang="am">አማ</span>}
      </button>
      <button
        type="button"
        className="pref-toggle pref-theme"
        onClick={toggleTheme}
        aria-label={dark ? t("Switch to light theme") : t("Switch to dark theme")}
        aria-pressed={dark}
        title={dark ? t("Light theme") : t("Dark theme")}
        tabIndex={tabIndex}
      >
        {dark ? (
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" /></svg>
        )}
      </button>
    </div>
  );
}
