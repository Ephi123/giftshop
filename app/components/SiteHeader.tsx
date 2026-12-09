"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import ProfileMenu from "./ProfileMenu";

type Section = "shop" | "story" | "orders" | "delivery" | "admin" | "account" | "product";

type SiteHeaderProps = {
  active?: Section;
  /** Number of items in the bag. Leave undefined on pages that don't load the bag. */
  bagCount?: number;
  /** On the shop page the bag opens in place; elsewhere it links back to the shop. */
  onOpenBag?: () => void;
  /** On the shop page this starts the "add a message" flow. */
  onAddMessage?: () => void;
};

export default function SiteHeader({ active, bagCount, onOpenBag, onAddMessage }: SiteHeaderProps) {
  const { data: session } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const roles = session?.user?.roles || [];
  const onShopPage = Boolean(onOpenBag);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const links: { key: Section; label: string; href: string }[] = [
    { key: "shop", label: "Shop", href: onShopPage ? "#shop" : "/#shop" },
    { key: "story", label: "How it works", href: onShopPage ? "#story" : "/#story" },
    { key: "orders", label: "Track an order", href: "/account/orders" },
    ...(roles.includes("delivery") ? [{ key: "delivery" as const, label: "Deliveries", href: "/delivery" }] : []),
    ...(roles.includes("admin") ? [{ key: "admin" as const, label: "Admin", href: "/admin" }] : []),
  ];

  function addMessage() {
    setMenuOpen(false);
    if (onAddMessage) onAddMessage();
    else window.location.assign("/#shop");
  }

  function openBag() {
    setMenuOpen(false);
    if (onOpenBag) onOpenBag();
    else window.location.assign("/?bag=1");
  }

  return (
    <>
      <header className={`nav-shell${scrolled ? " scrolled" : ""}${menuOpen ? " menu-open" : ""}`}>
        <div className="nav-bar">
          <button
            type="button"
            className="nav-burger"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>

          <a className="nav-brand" href="/" aria-label="Mesbo, መስቦ home">
            <span className="nav-brand-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32"><path d="M6 14h20v13H6zM4 9h24v5H4zM16 9v18M16 9h-5.5a3 3 0 1 1 3-3c0 2 2.5 3 2.5 3Zm0 0h5.5a3 3 0 1 0-3-3c0 2-2.5 3-2.5 3Z" /></svg>
            </span>
            <span className="nav-brand-text">
              <span className="brand-en">Mesbo</span>
              <span className="brand-am" lang="am">መስቦ</span>
            </span>
          </a>

          <nav className="nav-links" aria-label="Main navigation">
            {links.map((link) => (
              <a key={link.key} href={link.href} className={active === link.key ? "active" : ""} aria-current={active === link.key ? "page" : undefined}>
                {link.label}
              </a>
            ))}
          </nav>

          <div className="nav-actions">
            <button type="button" className="nav-cta" onClick={addMessage}>
              <span aria-hidden="true">♥</span> Send with a message
            </button>
            <ProfileMenu />
            <button type="button" className="nav-bag" onClick={openBag} aria-label={`Open bag${bagCount !== undefined ? `, ${bagCount} items` : ""}`}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 12H6.2L5 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>
              {bagCount !== undefined && bagCount > 0 && <span className="nav-bag-count">{bagCount > 99 ? "99+" : bagCount}</span>}
            </button>
          </div>
        </div>
      </header>

      <div
        id="mobile-menu"
        className={`nav-drawer${menuOpen ? " open" : ""}`}
        aria-hidden={!menuOpen}
        onMouseDown={(event) => { if (event.target === event.currentTarget) setMenuOpen(false); }}
      >
        <nav className="nav-drawer-panel" aria-label="Mobile navigation">
          <p className="nav-drawer-kicker">Menu</p>
          {links.map((link, index) => (
            <a key={link.key} href={link.href} className={active === link.key ? "active" : ""} onClick={() => setMenuOpen(false)} tabIndex={menuOpen ? 0 : -1}>
              <span className="nav-drawer-index">0{index + 1}</span>{link.label}<span aria-hidden="true">→</span>
            </a>
          ))}
          <button type="button" className="nav-drawer-cta" onClick={addMessage} tabIndex={menuOpen ? 0 : -1}>
            ♥ Send a gift with a message
          </button>
          <div className="nav-drawer-footer">
            {session?.user?.id
              ? <><a href="/account/profile" tabIndex={menuOpen ? 0 : -1}>My profile</a><a href="/account/security" tabIndex={menuOpen ? 0 : -1}>Security</a></>
              : <a href="/account" tabIndex={menuOpen ? 0 : -1}>Sign in or create an account</a>}
          </div>
        </nav>
      </div>
    </>
  );
}
