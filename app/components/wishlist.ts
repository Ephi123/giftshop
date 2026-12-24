"use client";

import { useSession } from "next-auth/react";
import { useEffect, useSyncExternalStore } from "react";

// The ♡ saved products, shared by every heart on the page. Signed out: kept in this browser.
// Signed in: kept in the account; the ones saved before signing in move there.

const LOCAL_KEY = "mesob-wishlist";
let saved = new Set<string>();
let loadedFor: string | null = null;
const listeners = new Set<() => void>();
const notify = () => { saved = new Set(saved); listeners.forEach((listener) => listener()); };

function readLocal(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(LOCAL_KEY) || "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 200) : [];
  } catch {
    return [];
  }
}
function writeLocal() {
  try { window.localStorage.setItem(LOCAL_KEY, JSON.stringify([...saved])); } catch { /* storage blocked */ }
}

async function load(userId: string | null) {
  const key = userId ?? "guest";
  if (loadedFor === key) return;
  loadedFor = key;
  const local = readLocal();
  if (!userId) {
    saved = new Set(local);
    notify();
    return;
  }
  try {
    if (local.length) {
      const moved = await fetch("/api/account/wishlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productIds: local, saved: true }) });
      if (moved.ok) window.localStorage.removeItem(LOCAL_KEY);
    }
    const response = await fetch("/api/account/wishlist", { cache: "no-store" });
    if (response.ok) saved = new Set(((await response.json()) as { ids: string[] }).ids);
  } catch { /* keep what we have */ }
  notify();
}

/** Saves or un-saves a product; resolves to whether it is saved now. */
export async function toggleSaved(productId: string, signedIn: boolean): Promise<boolean> {
  const next = !saved.has(productId);
  if (next) saved.add(productId); else saved.delete(productId);
  notify();
  if (!signedIn) { writeLocal(); return next; }
  const response = await fetch("/api/account/wishlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productIds: [productId], saved: next }) }).catch(() => null);
  if (!response?.ok) {
    // Undo: it wasn't saved.
    if (next) saved.delete(productId); else saved.add(productId);
    notify();
    return !next;
  }
  return next;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const empty = new Set<string>();

/** The saved product ids, loaded for whoever is signed in (or this browser). */
export function useWishlist(): { saved: Set<string>; signedIn: boolean; ready: boolean } {
  const { data: session, status } = useSession();
  const userId = session?.user?.id ?? null;
  useEffect(() => {
    if (status !== "loading") void load(userId);
  }, [status, userId]);
  const current = useSyncExternalStore(subscribe, () => saved, () => empty);
  return { saved: current, signedIn: Boolean(userId), ready: status !== "loading" && loadedFor === (userId ?? "guest") };
}
