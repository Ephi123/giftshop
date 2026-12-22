"use client";

import { DEALER_LINK_DAYS, DEALER_REF_KEY, normalizeCode } from "../lib/dealers";

// The dealer whose link brought this visitor: kept in the browser for 30 days, and sent with
// their order. A later dealer's link takes its place.

type Saved = { code: string; at: number };

export function rememberDealerFromUrl() {
  try {
    const code = normalizeCode(new URLSearchParams(window.location.search).get("ref"));
    if (code.length >= 4 && code.length <= 16) localStorage.setItem(DEALER_REF_KEY, JSON.stringify({ code, at: Date.now() } satisfies Saved));
  } catch {
    // Private browsing: no dealer is remembered.
  }
}

export function savedDealerCode(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(DEALER_REF_KEY) || "null") as Saved | null;
    if (!saved?.code || Date.now() - saved.at > DEALER_LINK_DAYS * 86_400_000) return "";
    return normalizeCode(saved.code);
  } catch {
    return "";
  }
}

export function saveDealerCode(code: string) {
  try {
    if (code) localStorage.setItem(DEALER_REF_KEY, JSON.stringify({ code: normalizeCode(code), at: Date.now() } satisfies Saved));
    else localStorage.removeItem(DEALER_REF_KEY);
  } catch {
    // Nothing to keep it in.
  }
}
