"use client";

import { useEffect, useRef, useState } from "react";
import { celebrate } from "../../components/celebrate";
import { formatMoney } from "../../lib/money";
import { PreferenceToggles, useT } from "../../components/Preferences";

type PaymentState = {
  orderNumber: string;
  paymentStatus: "paid" | "pending" | "cancelled" | "unpaid";
  currency: "ETB" | "USD";
  amountDue: number;
  hasGift: boolean;
  recipientNotified: boolean;
};

// Where Chapa sends the buyer back. The payment is checked on our server with
// Chapa's verify API; this page only shows the result.
export default function PaymentResult({ orderId }: { orderId: string }) {
  const t = useT();
  const [state, setState] = useState<PaymentState | null>(null);
  const [error, setError] = useState("");
  const [waitedOut, setWaitedOut] = useState(false);
  const [paying, setPaying] = useState(false);
  const celebrated = useRef(false);

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
      setError("We couldn't tell which order this payment was for. Check My orders.");
      return;
    }
    let stopped = false;
    let tries = 0;
    const check = async () => {
      tries += 1;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/payment`, { cache: "no-store" });
        if (response.status === 401) {
          setError("Sign in to see this order's payment.");
          return;
        }
        if (!response.ok) throw new Error();
        const result = await response.json() as PaymentState;
        if (stopped) return;
        setState(result);
        if (result.paymentStatus === "pending" && tries < 8) {
          window.setTimeout(() => void check(), 2000);
        } else if (result.paymentStatus === "pending") {
          setWaitedOut(true);
        }
      } catch {
        if (!stopped && tries < 15) window.setTimeout(() => void check(), 2500);
        else setError("We couldn't check your payment right now. Check My orders in a moment.");
      }
    };
    void check();
    return () => {
      stopped = true;
    };
  }, [orderId]);

  useEffect(() => {
    if (state?.paymentStatus === "paid" && !celebrated.current) {
      celebrated.current = true;
      window.setTimeout(() => celebrate({ y: window.innerHeight * 0.35 }), 250);
    }
  }, [state]);

  async function payAgain() {
    setPaying(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/pay`, { method: "POST" });
      const result = await response.json().catch(() => ({})) as { checkoutUrl?: string; paid?: boolean; error?: string };
      if (!response.ok) throw new Error(t(result.error || "We couldn't open the payment page."));
      if (result.checkoutUrl) window.location.assign(result.checkoutUrl);
      else window.location.reload();
    } catch (payError) {
      setError(payError instanceof Error ? payError.message : t("We couldn't open the payment page."));
      setPaying(false);
    }
  }

  const paid = state?.paymentStatus === "paid";
  const pending = state?.paymentStatus === "pending";
  const cancelled = state?.paymentStatus === "cancelled";

  return (
    <main className="recipient-page payment-page">
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> {t("SECURE PAYMENT · CHAPA")}</span>
        <PreferenceToggles />
      </header>
      <section className="recipient-card payment-card" aria-live="polite">
        {error ? (
          <>
            <span className="payment-icon payment-icon-warn" aria-hidden="true">!</span>
            <h1>{t("Something's")}<br /><em>{t("not quite right.")}</em></h1>
            <p className="payment-text">{t(error)}</p>
            <a className="button button-dark" href="/account/orders">{t("Go to My orders")} <span>→</span></a>
          </>
        ) : !state || (pending && !waitedOut) ? (
          <>
            <span className="spinner spinner-dark" aria-hidden="true" />
            <p className="recipient-kicker">{t("CONFIRMING WITH CHAPA")}</p>
            <h1>{t("Just a")}<br /><em>{t("moment…")}</em></h1>
            <p className="payment-text">{state ? t("We're checking your payment for order {number}. Please don't close this page.", { number: state.orderNumber }) : t("We're checking your payment. Please don't close this page.")}</p>
          </>
        ) : paid ? (
          <>
            <span className="payment-icon" aria-hidden="true">✓</span>
            <p className="recipient-kicker">{t("PAYMENT RECEIVED")}</p>
            <h1>{t("Thank you,")}<br /><em>{t("it's on its way.")}</em></h1>
            <p className="payment-amount">{formatMoney(state.amountDue, state.currency)}</p>
            <p className="payment-text">
              {t("Order {number} is paid and confirmed.", { number: state.orderNumber })}
              {state.hasGift ? " " + (state.recipientNotified ? t("We've texted the recipient that a gift is coming, with their message code.") : t("Your message is attached; we'll print its QR for the parcel.")) : ""}
            </p>
            <a className="button button-dark" href="/account/orders">{t("Track my order")} <span>→</span></a>
            <a className="text-button" href="/">{t("Back to the shop")}</a>
          </>
        ) : (
          <>
            <span className="payment-icon payment-icon-warn" aria-hidden="true">×</span>
            <p className="recipient-kicker">{cancelled ? t("ORDER EXPIRED") : t("PAYMENT NOT COMPLETED")}</p>
            <h1>{cancelled ? <>{t("This order")}<br /><em>{t("has expired.")}</em></> : <>{t("Your payment")}<br /><em>{t("didn't go through.")}</em></>}</h1>
            <p className="payment-text">
              {cancelled
                ? t("It wasn't paid within 2 hours, so it was cancelled and nothing was charged. Please place it again from the shop.")
                : waitedOut
                  ? t("We haven't received the payment for order {number} yet. If you finished paying, it will show as paid in My orders shortly. Otherwise, try again.", { number: state.orderNumber })
                  : t("Nothing was charged for order {number}. You can try again; the order is held for 2 hours.", { number: state.orderNumber })}
            </p>
            {cancelled
              ? <a className="button button-dark" href="/">{t("Back to the shop")} <span>→</span></a>
              : <button type="button" className="button button-dark" onClick={() => void payAgain()} disabled={paying}>{paying ? t("Opening Chapa…") : <>{t("Try paying again")} <span>↗</span></>}</button>}
            <a className="text-button" href="/account/orders">{t("My orders")}</a>
          </>
        )}
      </section>
      <footer className="recipient-footer">
        <a href="/">Mesbo · መስቦ</a>
        <span>{t("Payments processed by Chapa")}</span>
      </footer>
    </main>
  );
}
