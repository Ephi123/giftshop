"use client";

import { useEffect, useRef, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { usePreferences } from "./Preferences";
import { notificationLink, notificationPlace } from "../lib/notificationLinks";

/** onNewReplies: how many thank-you replies the customer hasn't heard or read yet. */
export default function ProfileMenu({ onNewReplies }: { onNewReplies?: (count: number) => void }) {
  const { data: session, status } = useSession();
  const { t, lang } = usePreferences();
  const user = session?.user;
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState(false);
  // The newest notification, shown as a pop-up when it arrives.
  const [toast, setToast] = useState<{ id: string; message: string; link: string } | null>(null);
  const [alerts, setAlerts] = useState<NotificationPermission | "unsupported">("unsupported");
  const lastUnread = useRef<number | null>(null);
  const roles = user?.roles || [];
  const hasBell = roles.includes("customer") || roles.includes("admin") || roles.includes("delivery") || roles.includes("service_owner") || roles.includes("shop_owner");
  const bellLink = roles.includes("admin") ? "/admin" : roles.includes("customer") ? "/account/notifications" : roles.includes("service_owner") ? "/service-owner" : roles.includes("shop_owner") ? "/shop-owner" : "/delivery";

  useEffect(() => {
    setAlerts(typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported");
  }, []);

  useEffect(() => {
    if (!user?.id || !hasBell) {
      setUnreadCount(0);
      setNotificationError(false);
      return;
    }

    let active = true;
    async function showNewest() {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      const list: unknown = await response.json();
      if (!response.ok || !Array.isArray(list)) return;
      const newest = (list as { id: string; message: string; messageAm: string | null; eventType?: string; orderId?: string | null; forRole?: string | null; readAt: string | null }[]).find((item) => !item.readAt);
      if (!newest || !active) return;
      const message = (lang === "am" && newest.messageAm) || newest.message;
      const link = notificationLink(newest, notificationPlace(newest, roles));
      setToast({ id: newest.id, message, link });
      if ("Notification" in window && Notification.permission === "granted" && document.visibilityState !== "visible") {
        try {
          const alert = new Notification("Mesob", { body: message, tag: newest.id, icon: "/favicon.ico" });
          alert.onclick = () => { window.focus(); window.location.assign(link); };
        } catch {
          // Some phones only allow alerts from an installed app; the pop-up still shows.
        }
      }
    }

    async function loadNotifications() {
      try {
        const response = await fetch("/api/notifications?summary=1", { cache: "no-store" });
        const result: unknown = await response.json();
        if (
          !response.ok || typeof result !== "object" || result === null ||
          !("unreadCount" in result) || typeof result.unreadCount !== "number"
        ) {
          throw new Error("Notifications could not be loaded.");
        }
        if (!active) return;
        const count = result.unreadCount;
        // Something new arrived since the last check (not on the first load).
        if (lastUnread.current !== null && count > lastUnread.current) void showNewest().catch(() => undefined);
        lastUnread.current = count;
        setUnreadCount(count);
        onNewReplies?.("newReplies" in result && typeof result.newReplies === "number" ? result.newReplies : 0);
        setNotificationError(false);
      } catch {
        if (active) setNotificationError(true);
      }
    }

    void loadNotifications();
    // Check by itself every 30 s (and when the tab comes back), so updates arrive
    // without reloading the page.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" || ("Notification" in window && Notification.permission === "granted")) {
        void loadNotifications();
      }
    }, 30_000);
    window.addEventListener("focus", loadNotifications);
    window.addEventListener("mesbo:notifications-changed", loadNotifications);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", loadNotifications);
      window.removeEventListener("mesbo:notifications-changed", loadNotifications);
    };
  }, [user?.id, hasBell, bellLink, lang]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 9_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function turnOnAlerts() {
    if (!("Notification" in window)) return;
    setAlerts(await Notification.requestPermission());
  }

  if (!user?.id) return status === "loading" ? null : <a className="profile-menu-signin" href="/account">{t("Sign in")}</a>;

  const identity = user.name?.trim() || t("My profile");
  const initials = identity
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

  async function handleSignOut() {
    await signOut({ redirect: false });
    window.location.assign("/");
  }

  return (
    <div className="account-nav-controls">
      {toast && (
        <div className="notification-toast" role="status" aria-live="polite">
          <span aria-hidden="true">🔔</span>
          <a href={toast.link} onClick={() => setToast(null)}>{t(toast.message)}</a>
          <button type="button" aria-label={t("Close")} onClick={() => setToast(null)}>×</button>
        </div>
      )}
      {hasBell && (
        <a
          className="order-notification-link"
          href={bellLink}
          aria-label={notificationError
            ? t("Order notifications, count unavailable")
            : t("{count} unread order notifications", { count: unreadCount })}
          title={notificationError ? t("Could not load order notifications") : t("Order notifications")}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" />
          </svg>
          {unreadCount > 0 && <span className="order-notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
        </a>
      )}
      <details className="profile-menu">
        <summary aria-label={t("Open profile menu for {name}", { name: identity })}>
          {user.profileImage
            ? <img src={user.profileImage} alt="" />
            : <span className="profile-menu-avatar">{initials}</span>}
          <span className="profile-menu-label">{identity}</span>
          <span className="profile-menu-caret" aria-hidden="true">⌄</span>
        </summary>
        <div className="profile-menu-panel">
          <div className="profile-menu-identity">
            <strong>{identity}</strong>
          </div>
          {user.roles.includes("admin") && <a href="/admin">{t("Admin dashboard")}</a>}
          {user.roles.includes("customer") && (
            <a className="profile-menu-orders" href="/account/notifications">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 8a5 5 0 0 1 10 0c0 5 2 5 2 6H3c0-1 2-1 2-6ZM8 17h4" />
              </svg>
              <span>{t("Notifications")}{unreadCount > 0 ? ` · ${unreadCount}` : ""}</span>
            </a>
          )}
          {user.roles.includes("customer") && <a href="/account/orders">{t("My orders")}</a>}
          {user.roles.includes("service_owner") && <a href="/service-owner">{t("My services")}</a>}
          {user.roles.includes("shop_owner") && <a href="/shop-owner">{t("My shop")}</a>}
          {user.roles.includes("customer") && <a href="/account/messages">{t("Gift messages")}</a>}
          <a href="/account/saved">♡ {t("Saved")}</a>
          <a href="/account/dates">🗓 {t("My dates")}</a>
          <a href="/account/invite">🎁 {t("Invite friends")}</a>
          <a href="/dealer">{t("Earn as a dealer")}</a>
          {alerts === "default" && (
            <button type="button" className="profile-menu-alerts" onClick={() => void turnOnAlerts()}>
              🔔 {t("Turn on delivery alerts")}
            </button>
          )}
          {alerts === "denied" && <small className="profile-menu-alerts-note">{t("Alerts are blocked in your browser settings.")}</small>}
          <a href="/account/profile">{t("Profile details")}</a>
          <a href="/account/security">{t("Password & security")}</a>
          <button type="button" onClick={() => void handleSignOut()}>{t("Sign out")}</button>
        </div>
      </details>
    </div>
  );
}
