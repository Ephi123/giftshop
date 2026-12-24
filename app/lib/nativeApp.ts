"use client";

import { useEffect, useState } from "react";

// The Mesob Android and iPhone app (mobile/, made with Capacitor) shows this website inside the
// app and adds window.Capacitor to it. These helpers tell the pages they are inside the app.

type CapacitorPlugin = { addListener?: (event: string, handler: (data: { canGoBack?: boolean }) => void) => unknown; exitApp?: () => void };
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, CapacitorPlugin | undefined>;
};

function capacitor(): CapacitorGlobal | undefined {
  return typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** True inside the Mesob app on a phone. */
export function inNativeApp(): boolean {
  try { return Boolean(capacitor()?.isNativePlatform?.()); } catch { return false; }
}

/** "android" or "ios" inside the app, otherwise "web". */
export function nativePlatform(): string {
  try { return inNativeApp() ? capacitor()?.getPlatform?.() ?? "web" : "web"; } catch { return "web"; }
}

/** inNativeApp() for a component: false on the server and the first render, so pages match. */
export function useInNativeApp(): boolean {
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(inNativeApp()), []);
  return inApp;
}

/** The app's plugins (camera, back button, …) by name, when inside the app. */
export function nativePlugin(name: string): CapacitorPlugin | undefined {
  return inNativeApp() ? capacitor()?.Plugins?.[name] : undefined;
}
