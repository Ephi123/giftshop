"use client";

import { useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { useT } from "../components/Preferences";
import { formatMoney } from "../lib/money";
import type { ShopOrder } from "../lib/shop";

// My orders: the delivery spot moved farther after payment, so the buyer pays the extra shipping
// before the gift ships. Coming back from the payment page, it checks the payment went through.

export default function ExtraShippingPay({ order }: { order: ShopOrder }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const due = order.extraShippingDue ?? 0;

  // Back from paying: ask the payment service, then show the order again.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!(due > 0) || params.get("extra") !== "1" || params.get("order") !== order.id) return;
    void fetch(`/api/orders/${order.id}/extra-shipping`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<{ due: number }> : null))
      .then((result) => {
        params.delete("extra");
        window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
        if (result && result.due < due) window.location.reload();
      })
      .catch(() => undefined);
  }, [due, order.id]);

  if (!(due > 0) || order.status === "Delivered") return null;
  const onDelivery = order.paymentStatus === "unpaid";

  async function pay() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${order.id}/extra-shipping`, { method: "POST" });
      if (!response.ok) throw new Error(await readApiError(response, "We couldn't open the payment page. Please try again in a moment."));
      const { checkoutUrl } = await response.json() as { checkoutUrl: string };
      window.location.assign(checkoutUrl);
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("We couldn't open the payment page. Please try again in a moment."));
      setBusy(false);
    }
  }

  return (
    <div className="extra-shipping" role="status">
      <b>📍 {t("The delivery location moved")}{order.extraShippingKm != null ? ` · ${t("{km} km", { km: order.extraShippingKm })}` : ""}</b>
      {onDelivery
        ? <span>{t("Shipping costs {amount} more. The delivery person collects it with the payment.", { amount: formatMoney(due, "ETB") })}</span>
        : (
          <>
            <span>{t("Shipping to the new spot costs {amount} more. Please pay it so the gift can ship.", { amount: formatMoney(due, "ETB") })}</span>
            <button type="button" className="button button-dark" disabled={busy} onClick={() => void pay()}>{busy ? t("Opening…") : t("Pay {amount}", { amount: formatMoney(due, "ETB") })}</button>
          </>
        )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
