"use client";

import MesobMark from "./MesobMark";
import { Fragment, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import ProfileMenu from "./ProfileMenu";
import { PreferenceToggles, useT } from "./Preferences";
import { ServicesDrawerLinks, ServicesNavLink } from "./ServicesMenu";
import SavedLink from "./SavedLink";

type Section = "shop" | "services" | "sellers" | "service-owner" | "shop-owner" | "story" | "orders" | "messages" | "dates" | "saved" | "delivery" | "admin" | "account" | "product" | "help";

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
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [newReplies, setNewReplies] = useState(0);
  const roles = session?.user?.roles || [];
  const onShopPage = Boolean(onOpenBag);
  const repliesBadge = newReplies > 0 && (
    <span className="nav-count" aria-label={newReplies === 1 ? t("1 new reply") : t("{count} new replies", { count: newReplies })}>{newReplies > 99 ? "99+" : newReplies}</span>
  );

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
    { key: "shop", label: t("Shop"), href: onShopPage ? "#shop" : "/#shop" },
    { key: "services", label: t("Services"), href: "/services" },
    { key: "sellers", label: t("Shops"), href: "/sellers" },
    { key: "story", label: t("How it works"), href: onShopPage ? "#story" : "/#story" },
    { key: "orders", label: t("Track an order"), href: "/account/orders" },
    ...(roles.includes("customer") ? [{ key: "messages" as const, label: t("Gift messages"), href: "/account/messages" }] : []),
    ...(roles.includes("delivery") ? [{ key: "delivery" as const, label: t("Deliveries"), href: "/delivery" }] : []),
    ...(roles.includes("service_owner") ? [{ key: "service-owner" as const, label: t("My services"), href: "/service-owner" }] : []),
    ...(roles.includes("shop_owner") ? [{ key: "shop-owner" as const, label: t("My shop"), href: "/shop-owner" }] : []),
    ...(roles.includes("admin") ? [{ key: "admin" as const, label: t("Admin"), href: "/admin" }] : []),
    { key: "help", label: t("Help"), href: "/support" },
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
            aria-label={menuOpen ? t("Close menu") : t("Open menu")}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span /><span /><span />
            {!menuOpen && roles.includes("customer") && repliesBadge}
          </button>

          <a className="nav-brand" href="/" aria-label={t("Mesob, መሶብ home")}>
            <span className="nav-brand-mark" aria-hidden="true">
              <MesobMark />
            </span>
            <span className="nav-brand-text">
              <span className="brand-en">Mesob</span>
            </span>
          </a>

          <nav className="nav-links" aria-label={t("Main navigation")}>
            {links.map((link) => (link.key === "services" ? <ServicesNavLink key={link.key} active={active === "services"} /> :
              <a key={link.key} href={link.href} className={active === link.key ? "active" : ""} aria-current={active === link.key ? "page" : undefined}>
                {link.label}{link.key === "messages" && repliesBadge}
              </a>
            ))}
          </nav>

          <div className="nav-actions">
            <button type="button" className="nav-cta" onClick={addMessage}>
              <span aria-hidden="true">♥</span> {t("Send with a message")}
            </button>
            <PreferenceToggles />
            <ProfileMenu onNewReplies={setNewReplies} />
            <SavedLink />
            <button type="button" className="nav-bag" onClick={openBag} aria-label={bagCount !== undefined ? t("Open bag, {count} items", { count: bagCount }) : t("Open bag")}>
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
        <nav className="nav-drawer-panel" aria-label={t("Mobile navigation")}>
          <p className="nav-drawer-kicker">{t("Menu")}</p>
          {links.map((link, index) => (
            <Fragment key={link.key}><a href={link.href} className={active === link.key ? "active" : ""} onClick={() => setMenuOpen(false)} tabIndex={menuOpen ? 0 : -1}>
              <span className="nav-drawer-index">0{index + 1}</span>{link.label}{link.key === "messages" && repliesBadge}<span aria-hidden="true">→</span>
            </a>
            {link.key === "services" && <ServicesDrawerLinks open={menuOpen} onChoose={() => setMenuOpen(false)} />}
            </Fragment>
          ))}
          <button type="button" className="nav-drawer-cta" onClick={addMessage} tabIndex={menuOpen ? 0 : -1}>
            ♥ {t("Send a gift with a message")}
          </button>
          <PreferenceToggles tabIndex={menuOpen ? 0 : -1} />
          <div className="nav-drawer-footer">
            {session?.user?.id
              ? <><a href="/account/profile" tabIndex={menuOpen ? 0 : -1}>{t("My profile")}</a><a href="/account/security" tabIndex={menuOpen ? 0 : -1}>{t("Security")}</a><a href="/dealer" tabIndex={menuOpen ? 0 : -1}>{t("Earn as a dealer")}</a></>
              : <a href="/account" tabIndex={menuOpen ? 0 : -1}>{t("Sign in or create an account")}</a>}
          </div>
        </nav>
      </div>
    </>
  );
}
