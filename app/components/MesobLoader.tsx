"use client";

import MesobMark from "./MesobMark";
import { usePreferences } from "./Preferences";

/**
 * Shown while a page or its data loads: the Mesob logo with its lid opening and closing again and
 * again (.mesob-loader in globals.css). People who asked for less motion see the lid pulse instead.
 */
export default function MesobLoader({ label, page = false }: { label?: string; page?: boolean }) {
  const { t } = usePreferences();
  return (
    <div className={`mesob-loader${page ? " mesob-loader-page" : ""}`} role="status" aria-live="polite">
      <MesobMark />
      <p>{label ?? t("Loading…")}</p>
    </div>
  );
}
