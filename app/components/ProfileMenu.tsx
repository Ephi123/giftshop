"use client";

import { useEffect, useState } from "react";
import { signOut, useSession } from "next-auth/react";

export default function ProfileMenu() {
  const { data: session, status } = useSession();
  const user = session?.user;
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState(false);

  useEffect(() => {
    if (!user?.id || !user.roles.includes("customer")) {
      setUnreadCount(0);
      setNotificationError(false);
      return;
    }

    let active = true;
    async function loadNotifications() {
      try {
        const response = await fetch("/api/notifications?summary=1");
        const result: unknown = await response.json();
        if (
          !response.ok || typeof result !== "object" || result === null ||
          !("unreadCount" in result) || typeof result.unreadCount !== "number"
        ) {
          throw new Error("Notifications could not be loaded.");
        }
        if (active) {
          setUnreadCount(result.unreadCount);
          setNotificationError(false);
        }
      } catch {
        if (active) setNotificationError(true);
      }
    }

    void loadNotifications();
    window.addEventListener("focus", loadNotifications);
    window.addEventListener("mesbo:notifications-changed", loadNotifications);
    return () => {
      active = false;
      window.removeEventListener("focus", loadNotifications);
      window.removeEventListener("mesbo:notifications-changed", loadNotifications);
    };
  }, [user?.id, user?.roles]);

  if (!user?.id) return status === "loading" ? null : <a className="profile-menu-signin" href="/account">Sign in</a>;

  const identity = user.name?.trim() || "My profile";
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
      {user.roles.includes("customer") && (
        <a
          className="order-notification-link"
          href="/account/orders"
          aria-label={notificationError
            ? "Order notifications, count unavailable"
            : `${unreadCount} unread order notifications`}
          title={notificationError ? "Could not load order notifications" : "Order notifications"}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" />
          </svg>
          {unreadCount > 0 && <span className="order-notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
        </a>
      )}
      <details className="profile-menu">
        <summary aria-label={`Open profile menu for ${identity}`}>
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
          {user.roles.includes("admin") && <a href="/admin">Admin dashboard</a>}
          {user.roles.includes("customer") && (
            <a className="profile-menu-orders" href="/account/orders">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 8a5 5 0 0 1 10 0c0 5 2 5 2 6H3c0-1 2-1 2-6ZM8 17h4" />
              </svg>
              <span>Order tracking &amp; notifications</span>
            </a>
          )}
          <a href="/account/profile">Profile details</a>
          <a href="/account/security">Password &amp; security</a>
          <button type="button" onClick={() => void handleSignOut()}>Sign out</button>
        </div>
      </details>
    </div>
  );
}
