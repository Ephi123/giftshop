"use client";

import { useEffect, useRef, useState } from "react";
import { usePreferences } from "./Preferences";
import { serviceTypeIcon, servicesLink, type ServiceKinds } from "../lib/services";

/** The kinds of services, loaded the first time the menu is opened. */
function useServiceKinds(wanted: boolean): ServiceKinds | null {
  const [kinds, setKinds] = useState<ServiceKinds | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!wanted || asked.current) return;
    asked.current = true;
    fetch("/api/services/kinds", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<ServiceKinds> : Promise.reject()))
      .then(setKinds)
      // The link to all services still works; opening the menu again tries once more.
      .catch(() => { asked.current = false; });
  }, [wanted]);
  return kinds;
}

function KindLinks({ kinds, tabIndex, onChoose }: { kinds: ServiceKinds | null; tabIndex?: number; onChoose?: () => void }) {
  const { t } = usePreferences();
  const link = (href: string, icon: string, label: string, count?: number) => (
    <a key={href} href={href} tabIndex={tabIndex} onClick={onChoose}><span aria-hidden="true">{icon}</span>{label}{count !== undefined && <small>{count}</small>}</a>
  );
  return (
    <>
      {link("/services", "✳", t("All services"))}
      {kinds?.kinds.map((kind) => link(servicesLink(kind.type), serviceTypeIcon(kind.type), t(kind.type), kind.count))}
      {Boolean(kinds?.packages) && link(servicesLink("packages"), "🎁", t("Packages"), kinds?.packages)}
      {Boolean(kinds?.onSale) && link("/services?sale=1", "🏷️", t("On sale"), kinds?.onSale)}
    </>
  );
}

/** "Services" in the menu bar: the link, and its categories underneath on hover or with the arrow. */
export function ServicesNavLink({ active }: { active: boolean }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const kinds = useServiceKinds(open);
  return (
    <div
      className={`nav-services${open ? " open" : ""}${active ? " active" : ""}`}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setOpen(false); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
    >
      <a href="/services" className={active ? "active" : ""} aria-current={active ? "page" : undefined}>{t("Services")}</a>
      <button
        type="button"
        aria-label={t("Kinds of services")}
        aria-expanded={open}
        // A mouse has opened it already by being here.
        onClick={(event) => setOpen((event.nativeEvent as PointerEvent).pointerType === "mouse" ? true : !open)}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
      {open && <div className="nav-services-panel"><div><KindLinks kinds={kinds} onChoose={() => setOpen(false)} /></div></div>}
    </div>
  );
}

/** The same categories in the phone menu. */
export function ServicesDrawerLinks({ open, onChoose }: { open: boolean; onChoose: () => void }) {
  const kinds = useServiceKinds(open);
  if (!kinds?.kinds.length) return null;
  return <div className="nav-drawer-kinds"><KindLinks kinds={kinds} tabIndex={open ? 0 : -1} onChoose={onChoose} /></div>;
}
