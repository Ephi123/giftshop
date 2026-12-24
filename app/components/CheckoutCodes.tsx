"use client";

import { useEffect, useState } from "react";
import { type DealerCheck, normalizeCode, type PromoCheck } from "../lib/dealers";
import { readApiError } from "./form";
import { saveDealerCode, savedDealerCode } from "./dealerRef";
import { forgetInvite, savedInviteCode } from "./inviteRef";
import { usePreferences } from "./Preferences";

// Checkout's codes: a promo code (a percent off: Mesob's on the whole bag, a shop's or service's
// on their items), and the dealer whose link brought the customer. Dealers work only by their link:
// there is no dealer code to type.

export default function CheckoutCodes({ promo, onPromo, discount, dealer, onDealer, price }: {
  promo: PromoCheck | null;
  onPromo: (promo: PromoCheck | null) => void;
  /** What the promo code takes off this bag (birr). */
  discount: number;
  dealer: DealerCheck | null;
  onDealer: (dealer: DealerCheck | null) => void;
  price: (birr: number) => string;
}) {
  const { t } = usePreferences();
  const [promoText, setPromoText] = useState("");
  const [busy, setBusy] = useState(false);
  const [promoError, setPromoError] = useState("");

  // The dealer whose link brought them: checked once, forgotten if it no longer works.
  useEffect(() => {
    const code = savedDealerCode();
    if (!code || dealer) return;
    fetch(`/api/codes?dealer=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(async (response) => {
        if (response.ok) onDealer(await response.json() as DealerCheck);
        else if (response.status === 404) saveDealerCode("");
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A friend's invite link: its code is applied by itself (a first order only; otherwise forgotten).
  useEffect(() => {
    const code = savedInviteCode();
    if (!code || promo) return;
    fetch(`/api/codes?promo=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(async (response) => {
        if (response.ok) onPromo(await response.json() as PromoCheck);
        else if (response.status === 404 || response.status === 409) forgetInvite();
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function checkPromo() {
    const code = normalizeCode(promoText);
    setPromoError("");
    if (code.length < 4) return setPromoError(t("Enter the code."));
    setBusy(true);
    try {
      const response = await fetch(`/api/codes?promo=${encodeURIComponent(code)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The code could not be checked. Please try again."));
      onPromo(await response.json() as PromoCheck);
      setPromoText("");
    } catch (cause) {
      setPromoError(cause instanceof Error ? t(cause.message) : t("The code could not be checked. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="checkout-codes">
      {promo ? (
        <div className={`checkout-code-applied${discount > 0 ? "" : " checkout-code-unused"}`}>
          <span>
            <span><b>🏷 {promo.code}</b> · {t("{percent}% off", { percent: promo.percent })}</span>
            {promo.ownerName && <small>{discount > 0
              ? t("On {name}'s items", { name: promo.ownerName })
              : t("This code is for {name}'s items, and none are in your bag.", { name: promo.ownerName })}</small>}
          </span>
          {discount > 0 && <b className="checkout-code-off">−{price(discount)}</b>}
          <button type="button" className="text-button" onClick={() => onPromo(null)}>{t("Remove")}</button>
        </div>
      ) : (
        <div className="checkout-code-row">
          <label className="visually-hidden" htmlFor="checkout-promo">{t("Promo code")}</label>
          <input id="checkout-promo" value={promoText} onChange={(event) => setPromoText(event.target.value.toUpperCase())} maxLength={16}
            placeholder={t("Promo code")} autoComplete="off" autoCapitalize="characters"
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void checkPromo(); } }} />
          <button type="button" className="button button-outline" disabled={busy} onClick={() => void checkPromo()}>{busy ? t("Checking…") : t("Apply")}</button>
        </div>
      )}
      {promoError && <p className="form-error" role="alert">{promoError}</p>}

      {dealer && (
        <p className="checkout-dealer">
          ✦ {t("Recommended by {name}", { name: dealer.name })}
          <button type="button" className="text-button" onClick={() => { onDealer(null); saveDealerCode(""); }}>{t("Remove")}</button>
        </p>
      )}
    </div>
  );
}
