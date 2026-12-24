"use client";

import { normalizeCode } from "../lib/dealers";
import { INVITE_DAYS, INVITE_KEY } from "../lib/referrals";

// A friend's invite link (?invite=CODE) on any page: the code is kept in the browser for a while
// and applied at checkout as a promo code (a first order only).

type Saved = { code: string; at: number; seen?: boolean };

export function rememberInviteFromUrl() {
  try {
    const code = normalizeCode(new URLSearchParams(window.location.search).get("invite"));
    if (code.length >= 4 && code.length <= 16) localStorage.setItem(INVITE_KEY, JSON.stringify({ code, at: Date.now() } satisfies Saved));
  } catch { /* private browsing: nothing kept */ }
}

function read(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(INVITE_KEY) || "null") as Saved | null;
    if (!saved?.code || Date.now() - saved.at > INVITE_DAYS * 86_400_000) return null;
    return { ...saved, code: normalizeCode(saved.code) };
  } catch {
    return null;
  }
}

export const savedInviteCode = () => read()?.code ?? "";
/** Whether the welcome was already shown for this invite. */
export const inviteWelcomed = () => Boolean(read()?.seen);

export function markInviteWelcomed() {
  const saved = read();
  try { if (saved) localStorage.setItem(INVITE_KEY, JSON.stringify({ ...saved, seen: true })); } catch { /* nothing kept */ }
}

export function forgetInvite() {
  try { localStorage.removeItem(INVITE_KEY); } catch { /* nothing kept */ }
}
