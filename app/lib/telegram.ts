"use client";

import { useEffect, useState } from "react";

// The shop opened inside Telegram as a Mini App. Telegram adds #tgWebAppData=… to the first
// address; that is gone after the first page change, so it is remembered for the tab.

const KEY = "mesbo-telegram";

export function openedInTelegram(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.location.hash.includes("tgWebAppData")) sessionStorage.setItem(KEY, "1");
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return window.location.hash.includes("tgWebAppData");
  }
}

/** True inside Telegram (false on the first render, so server and browser agree). */
export function useInTelegram(): boolean {
  const [inTelegram, setInTelegram] = useState(false);
  useEffect(() => setInTelegram(openedInTelegram()), []);
  return inTelegram;
}

type ContactAnswer = { status?: string; response?: string };
type MiniApp = {
  initData?: string;
  requestContact?: (callback: (shared: boolean, answer?: ContactAnswer) => void) => void;
};

function miniApp(): MiniApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: MiniApp } }).Telegram?.WebApp;
}

/** Telegram's signed data about the person, for signing in ("" outside Telegram). */
export function telegramInitData(): string {
  return typeof window === "undefined" ? "" : miniApp()?.initData || "";
}

/**
 * Asks Telegram for the person's phone number. Resolves to Telegram's signed answer,
 * or "" if they said no (or this Telegram is too old to ask).
 */
export function requestTelegramPhone(): Promise<string> {
  const app = typeof window === "undefined" ? undefined : miniApp();
  if (!app?.requestContact) return Promise.resolve("");
  return new Promise((resolve) => {
    try {
      app.requestContact!((shared, answer) => resolve(shared && answer?.response ? answer.response : ""));
    } catch {
      resolve("");
    }
  });
}
