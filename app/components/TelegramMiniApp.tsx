"use client";

import { getSession, signIn, useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dashboardFor } from "../lib/afterSignIn";
import { openedInTelegram } from "../lib/telegram";

// Inside Telegram: loads Telegram's Mini App script, opens the shop full height, matches
// Telegram's top bar to the page, and shows Telegram's own Back button away from the home
// page. Someone who already has a Mesob account from Telegram is signed in by themselves.
// Outside Telegram it does nothing and loads nothing.

type TelegramWebApp = {
  initData?: string;
  ready(): void;
  expand(): void;
  openTelegramLink?(url: string): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  BackButton: { show(): void; hide(): void; onClick(callback: () => void): void; offClick(callback: () => void): void };
};

declare global {
  interface Window { Telegram?: { WebApp?: TelegramWebApp } }
}

const SCRIPT = "https://telegram.org/js/telegram-web-app.js";

export default function TelegramMiniApp() {
  const [app, setApp] = useState<TelegramWebApp | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const { status } = useSession();

  useEffect(() => {
    if (!openedInTelegram()) return;
    document.documentElement.dataset.telegram = "1";
    const start = () => {
      const webApp = window.Telegram?.WebApp;
      if (!webApp) return;
      webApp.ready();
      webApp.expand();
      const background = getComputedStyle(document.body).backgroundColor;
      const hex = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(background);
      if (hex) {
        const color = `#${hex.slice(1).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;
        webApp.setHeaderColor?.(color);
        webApp.setBackgroundColor?.(color);
      }
      setApp(webApp);
    };
    if (window.Telegram?.WebApp) return start();
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = start;
    document.head.appendChild(script);
  }, []);

  // Once per visit, so signing out inside Telegram isn't undone straight away.
  useEffect(() => {
    if (!app?.initData || status !== "unauthenticated") return;
    try {
      if (sessionStorage.getItem("mesbo-telegram-signin")) return;
      sessionStorage.setItem("mesbo-telegram-signin", "1");
    } catch {
      return;
    }
    void signIn("telegram", { initData: app.initData, create: "0", redirect: false })
      .then(async (result) => {
        if (!result || result.error) return;
        // Staff who opened the shop's front page go to their dashboard; a link from a
        // notification stays on its page.
        const session = window.location.pathname === "/" ? await getSession() : null;
        const dashboard = dashboardFor(session?.user?.roles ?? []);
        if (dashboard) window.location.replace(dashboard);
        else window.location.reload();
      })
      .catch(() => undefined);
  }, [app, status]);

  useEffect(() => {
    if (!app) return;
    if (pathname === "/") {
      app.BackButton.hide();
      return;
    }
    // After paying, the page before is Chapa's used checkout ("Session expired"), so Back
    // goes to the order instead.
    const back = () => {
      if (pathname.startsWith("/checkout/complete")) {
        const order = new URLSearchParams(window.location.search).get("order");
        router.replace(order ? `/account/orders?order=${encodeURIComponent(order)}` : "/account/orders");
        return;
      }
      if (window.history.length > 1) router.back();
      else router.push("/");
    };
    app.BackButton.show();
    app.BackButton.onClick(back);
    return () => app.BackButton.offClick(back);
  }, [app, pathname, router]);

  return null;
}
