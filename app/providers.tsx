"use client";

import { SessionProvider } from "next-auth/react";
import { useEffect } from "react";
import { rememberDealerFromUrl } from "./components/dealerRef";
import { rememberInviteFromUrl } from "./components/inviteRef";
import { PreferencesProvider } from "./components/Preferences";
import type { Lang } from "./lib/i18n";

export default function Providers({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  // A dealer's link (?ref=CODE) on any page: their code goes with this visitor's order.
  // A friend's invite (?invite=CODE): its discount is applied at checkout.
  useEffect(() => { rememberDealerFromUrl(); rememberInviteFromUrl(); }, []);
  return (
    <SessionProvider>
      <PreferencesProvider initialLang={lang}>{children}</PreferencesProvider>
    </SessionProvider>
  );
}
