"use client";

import { useEffect } from "react";
import { inNativeApp, nativePlatform, nativePlugin } from "../lib/nativeApp";

// Inside the Mesob phone app: marks the page (<html class="in-app" data-platform="android">),
// and makes Android's Back button close an open bag, checkout or window first, then go back a
// page, and only on the first page leave the app.

const openWindow = '[role="dialog"], [aria-modal="true"], dialog[open]';

export default function NativeApp() {
  useEffect(() => {
    if (!inNativeApp()) return;
    const root = document.documentElement;
    root.classList.add("in-app");
    root.dataset.platform = nativePlatform();
    const app = nativePlugin("App");
    const listener = app?.addListener?.("backButton", ({ canGoBack }) => {
      if (document.querySelector(openWindow)) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        return;
      }
      if (canGoBack || window.history.length > 1) window.history.back();
      else app.exitApp?.();
    }) as Promise<{ remove?: () => void }> | { remove?: () => void } | undefined;
    return () => {
      void Promise.resolve(listener).then((handle) => handle?.remove?.()).catch(() => undefined);
    };
  }, []);
  return null;
}
