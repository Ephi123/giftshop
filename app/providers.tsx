"use client";

import { SessionProvider } from "next-auth/react";
import { PreferencesProvider } from "./components/Preferences";
import type { Lang } from "./lib/i18n";

export default function Providers({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <SessionProvider>
      <PreferencesProvider initialLang={lang}>{children}</PreferencesProvider>
    </SessionProvider>
  );
}
