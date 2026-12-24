"use client";

import { useEffect, useState } from "react";
import type { Translate } from "../lib/i18n";
import { usePreferences } from "./Preferences";
import { forgetInvite, inviteWelcomed, markInviteWelcomed, savedInviteCode } from "./inviteRef";

/** On the shop, for someone who opened a friend's invite link: who invited them and what they get. */
export default function InviteWelcome({ translate }: { translate?: Translate }) {
  const preferences = usePreferences();
  const t = translate ?? preferences.t;
  const [invite, setInvite] = useState<{ name: string; percent: number } | null>(null);

  useEffect(() => {
    const code = savedInviteCode();
    if (!code || inviteWelcomed()) return;
    let active = true;
    void fetch(`/api/invite/${encodeURIComponent(code)}`)
      .then(async (response) => {
        if (response.status === 404) { forgetInvite(); return null; }
        return response.ok ? ((await response.json()) as { name: string; percent: number }) : null;
      })
      .then((found) => { if (active && found) setInvite(found); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!invite) return null;
  const close = () => { markInviteWelcomed(); setInvite(null); };
  return (
    <aside className="upcoming-date invite-welcome">
      <span aria-hidden="true">🎁</span>
      <p>
        <b>{t("{name} invited you to Mesob!", { name: invite.name })}</b>{" "}
        {t("You get {percent}% off your first order. It's added at checkout by itself.", { percent: invite.percent })}
      </p>
      <a className="button button-dark" href="#shop" onClick={close}>{t("Find a gift")} <span>→</span></a>
      <button type="button" className="upcoming-close" onClick={close} aria-label={t("Dismiss")}>×</button>
    </aside>
  );
}
