"use client";

import { usePreferences } from "./Preferences";
import { useWishlist } from "./wishlist";

/** ♡ in the header: the saved products, with how many. */
export default function SavedLink() {
  const { t } = usePreferences();
  const { saved } = useWishlist();
  return (
    <a className="nav-saved" href="/account/saved" aria-label={saved.size ? t("Saved, {count} products", { count: saved.size }) : t("Saved")} title={t("Saved")}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4z" /></svg>
      {saved.size > 0 && <span className="nav-bag-count">{saved.size > 99 ? "99+" : saved.size}</span>}
    </a>
  );
}
