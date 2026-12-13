"use client";

import { useEffect, useRef, useState } from "react";

// On the delivery screen: while the driver has an accepted delivery on the way,
// their position is sent every few seconds, so the customer and the shop can follow
// it, and the order moves to "nearly there" and "arrived" by itself. A web page can
// only do this while it's open, so it also keeps the screen awake where it can.

const SEND_EVERY_MS = 10_000;
const SEND_AFTER_METERS = 40;

type Position = { latitude: number; longitude: number; accuracy: number };
type Props = { active: number; onEvent?: (message: string) => void };

function distance(a: Position, b: Position) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

export default function DriverLocationSharer({ active, onEvent }: Props) {
  const [state, setState] = useState<"off" | "starting" | "sharing" | "denied" | "unsupported">("off");
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const lastSent = useRef<{ at: number; position: Position } | null>(null);
  const latest = useRef<Position | null>(null);
  const sending = useRef(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (active === 0) {
      setState("off");
      return;
    }
    if (!("geolocation" in navigator)) {
      setState("unsupported");
      return;
    }
    setState("starting");

    async function send(force = false) {
      const position = latest.current;
      if (!position || sending.current) return;
      const previous = lastSent.current;
      const due = !previous || Date.now() - previous.at >= SEND_EVERY_MS || distance(previous.position, position) >= SEND_AFTER_METERS;
      if (!force && !due) return;
      sending.current = true;
      try {
        const response = await fetch("/api/delivery/location", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(position),
        });
        if (!response.ok) return;
        lastSent.current = { at: Date.now(), position };
        setSentAt(Date.now());
        const result = (await response.json().catch(() => null)) as { events?: { orderNumber: string; event: string }[] } | null;
        for (const event of result?.events || []) {
          onEventRef.current?.(event.event === "arrived"
            ? `You've arrived for ${event.orderNumber}. The sender and the shop were told. Hand over the parcel and send the code.`
            : `You're less than 1 km from the drop-off for ${event.orderNumber}. The recipient was texted to get ready.`);
        }
      } catch {
        // Offline for a moment: the next position will try again.
      } finally {
        sending.current = false;
      }
    }

    const watch = navigator.geolocation.watchPosition(
      (fix) => {
        latest.current = { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracy: Math.round(fix.coords.accuracy) };
        setState("sharing");
        void send();
      },
      (problem) => setState(problem.code === problem.PERMISSION_DENIED ? "denied" : "starting"),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
    );
    // A phone standing still sends no new fixes: send the last one again now and then.
    const heartbeat = window.setInterval(() => void send(), SEND_EVERY_MS);
    const clock = window.setInterval(() => setNow(Date.now()), 5_000);

    // Keep the screen on while sharing, where the browser allows it.
    let wakeLock: { release: () => Promise<void> } | null = null;
    const wake = async () => {
      try {
        const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } };
        if (nav.wakeLock && document.visibilityState === "visible") wakeLock = await nav.wakeLock.request("screen");
      } catch {
        wakeLock = null;
      }
    };
    void wake();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void wake();
        void send(true);
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      navigator.geolocation.clearWatch(watch);
      window.clearInterval(heartbeat);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisible);
      void wakeLock?.release().catch(() => undefined);
    };
  }, [active]);

  if (active === 0) return null;
  const seconds = sentAt ? Math.round((now - sentAt) / 1000) : null;
  return (
    <div className={`driver-sharing driver-sharing-${state}`} role="status" aria-live="polite">
      <span className="tracking-live-dot" aria-hidden="true" />
      <div>
        {state === "sharing" ? (
          <>
            <b>Sharing your live location ({active} {active === 1 ? "delivery" : "deliveries"} on the way)</b>
            <small>
              {seconds === null ? "Sending…" : seconds < 30 ? "Updated just now" : `Last sent ${Math.round(seconds / 60) || 1} min ago`}.
              {" "}Keep this page open while you drive: the customer sees you on the map and the recipient is texted when you&apos;re close.
            </small>
          </>
        ) : state === "denied" ? (
          <>
            <b>Location is blocked</b>
            <small>Allow location for this site in your browser settings, then reload. Without it, customers can&apos;t follow the delivery and arrival isn&apos;t detected.</small>
          </>
        ) : state === "unsupported" ? (
          <>
            <b>This browser can&apos;t share location</b>
            <small>Open the delivery page in Chrome or Safari on your phone.</small>
          </>
        ) : (
          <>
            <b>Starting live location…</b>
            <small>Allow location access when your phone asks.</small>
          </>
        )}
      </div>
    </div>
  );
}
