"use client";

import { useState } from "react";
import { usePreferences } from "./Preferences";
import { toggleSaved, useWishlist } from "./wishlist";

/** ♡ on a product: save it for later (Account → Saved). */
export default function WishlistButton({ productId, name, large = false }: { productId: string; name: string; large?: boolean }) {
  const { t } = usePreferences();
  const { saved, signedIn } = useWishlist();
  const [pop, setPop] = useState(false);
  const isSaved = saved.has(productId);
  return (
    <button
      type="button"
      className={`wish-heart${large ? " wish-heart-large" : ""}${isSaved ? " saved" : ""}${pop ? " pop" : ""}`}
      aria-pressed={isSaved}
      aria-label={isSaved ? t("Remove {name} from saved", { name }) : t("Save {name} for later", { name })}
      title={isSaved ? t("Saved") : t("Save for later")}
      onClick={() => {
        setPop(true);
        window.setTimeout(() => setPop(false), 400);
        void toggleSaved(productId, signedIn);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4z" /></svg>
      {large && <span>{isSaved ? t("Saved") : t("Save for later")}</span>}
    </button>
  );
}
